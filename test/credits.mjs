// Netlify credit rates for Free, Personal and Pro credit based plans. Source: docs.netlify.com, how credits work, read 16 November 2026.
export const RATES = { bandwidthPerGB: 20, requestsPer10k: 2, computePerGBHour: 10, deploy: 15, forms: 0 };
export function credits({ computeSeconds, memGB = 1, requests, bytes }) {
  const compute = computeSeconds * memGB / 3600 * RATES.computePerGBHour;
  const web = requests / 10000 * RATES.requestsPer10k;
  const bandwidth = bytes / 1e9 * RATES.bandwidthPerGB;
  const total = compute + web + bandwidth;
  const r = (x) => Math.round(x * 1000) / 1000;
  return { compute: r(compute), webRequests: r(web), bandwidth: r(bandwidth), total: r(total), plusOneDeploy: r(total + RATES.deploy), ofFreePlan300: r((total + RATES.deploy) / 300 * 100) + '%' };
}
