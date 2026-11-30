export const USGSConfig = {
  URL: "https://earthquake.usgs.gov/fdsnws/event/1/",
  RequestDelay: 1000,
  Format: "geojson",
  SoftLimit: 15000,
  HardLimit: 20000,
  TimeOrigin: -14831768935000,
  // Minutes between scheduled checks — not env-configurable, see
  // backend/.env.example's "Scheduler intervals" section for why.
  DefaultRefreshRateMinutes: 5,
};
