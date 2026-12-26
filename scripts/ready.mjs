import { setTimeout as sleep } from 'node:timers/promises';

const endpoints = ['IDENTITY', 'ORDER', 'PRICING', 'PAYMENT', 'DISPATCH', 'NOTE'].map(service => process.env[service + '_URL']);

endpoints.push('http://127.0.0.1:3000');

for (let i = 0; i < 90; i++) {
  const statuses = await Promise.all(endpoints.map(async base => {
    try {
      return (await fetch(base + '/health', {
        signal: AbortSignal.timeout(2500)
      })).ok;
    }
    catch {
      return false;
    }
  }));
  if (statuses.every(Boolean)) {
    console.log("Ready: http://localhost:5173"); process.exit(0);
  }
  if (i % 5 === 0) {
    console.log("Waiting for", endpoints.filter((_, j) => !statuses[j]).join(', '));
  }

  await sleep(2000);
}
console.error("Check docker compose logs --tail=60"); process.exit(1);
