import {
  defaultWeatherCoordinates,
  liputan7Motion,
  mapWmoCode,
  openMeteoResponseSchema,
  weatherForecastSchema,
  weatherLocationSchema
} from "@newscg/shared";
import type { WeatherForecast } from "@newscg/shared";

const slotMs = 3 * 60 * 60 * 1000;

export interface WeatherCacheStore {
  getCachedWeather(adm4: string): WeatherForecast | null;
  saveCachedWeather(adm4: string, forecast: WeatherForecast): void;
}

export function createWeatherService(
  store: WeatherCacheStore,
  fetcher: typeof fetch = fetch,
  now = Date.now
) {
  const cache = new Map<string, WeatherForecast>();
  const retryAfter = new Map<string, number>();

  async function load(adm4: string): Promise<WeatherForecast> {
    const timestamp = now();
    const coords = defaultWeatherCoordinates[adm4] || {
      lat: -6.2088,
      lon: 106.8456,
      city: "Jakarta",
      village: "Kemayoran",
      timezone: "Asia/Jakarta"
    };
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lon}&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&timezone=auto`;

    let response: Response;
    try {
      response = await fetcher(url, {
        signal: AbortSignal.timeout(6000),
        headers: { Accept: "application/json" }
      });
    } catch (networkError) {
      const offlineCache = store.getCachedWeather(adm4);
      if (offlineCache) {
        const refreshed = {
          ...offlineCache,
          expiresAt: new Date(timestamp + slotMs).toISOString(),
          fetchedAt: new Date(timestamp).toISOString()
        };
        cache.set(adm4, refreshed);
        return refreshed;
      }
      throw new Error(`Koneksi cuaca tidak tersedia: ${networkError instanceof Error ? networkError.message : "Jaringan offline"}`);
    }

    if (!response.ok) {
      const offlineCache = store.getCachedWeather(adm4);
      if (offlineCache) return offlineCache;
      throw new Error(`Penyedia cuaca mengembalikan HTTP ${response.status}`);
    }

    const raw = await response.json();
    if (raw && typeof raw === "object" && "current" in raw && "daily" in raw) {
      const data = openMeteoResponseSchema.parse(raw);
      const wmo = mapWmoCode(data.current.weather_code);
      const temp = Math.round(data.current.temperature_2m);
      const minTemp = Math.round(data.daily.temperature_2m_min[0] ?? temp - 3);
      const maxTemp = Math.round(data.daily.temperature_2m_max[0] ?? temp + 3);
      const forecastDate = data.daily.time[0] ?? new Date(timestamp).toISOString().slice(0, 10);
      const currentTimeStr = data.current.time.includes("T") ? `${data.current.time}:00Z` : `${data.current.time.replace(" ", "T")}Z`;
      const validAt = Number.isFinite(Date.parse(currentTimeStr))
        ? new Date(currentTimeStr).toISOString()
        : new Date(timestamp).toISOString();

      const forecast = weatherForecastSchema.parse({
        adm4,
        village: coords.village,
        city: coords.city,
        timezone: data.timezone || coords.timezone,
        condition: wmo.condition,
        description: wmo.label,
        temperature: temp,
        minimum: minTemp,
        maximum: maxTemp,
        validAt,
        expiresAt: new Date(timestamp + slotMs).toISOString(),
        forecastDate,
        fetchedAt: new Date(timestamp).toISOString(),
        source: "Open-Meteo",
        sourceUrl: "https://open-meteo.com",
        isDaytime: Boolean(data.current.is_day)
      });

      if (cache.size >= 128) cache.delete(cache.keys().next().value!);
      cache.set(adm4, forecast);
      store.saveCachedWeather(adm4, forecast);
      return forecast;
    }

    throw new Error("Format respons cuaca tidak dikenali");
  }

  // Note: Do not share in-flight Promises across requests in Cloudflare Workers.
  // Under `handle_cross_request_promise_resolution`, awaiting a Promise created by
  // another request that has ended throws a runtime error and poisons the cache.
  return async (value: string): Promise<WeatherForecast> => {
    const adm4 = weatherLocationSchema.shape.adm4.parse(value);
    const cached = cache.get(adm4);
    if (cached && now() - Date.parse(cached.fetchedAt) < liputan7Motion.weatherRefreshMs && now() < Date.parse(cached.expiresAt)) {
      return cached;
    }
    if ((retryAfter.get(adm4) || 0) > now()) {
      const fallback = store.getCachedWeather(adm4);
      if (fallback) return fallback;
      throw new Error("Layanan cuaca sedang sibuk. Menggunakan data cache lokal.");
    }
    try {
      return await load(adm4);
    } catch (error: unknown) {
      const offline = store.getCachedWeather(adm4);
      if (offline) {
        cache.set(adm4, offline);
        return offline;
      }
      if (retryAfter.size >= 128) retryAfter.delete(retryAfter.keys().next().value!);
      retryAfter.set(adm4, now() + 60000);
      throw new Error(`Cuaca otomatis belum tersedia: ${error instanceof Error ? error.message : "Data cuaca tidak valid"}`);
    }
  };
}
