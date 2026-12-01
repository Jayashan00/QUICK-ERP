import assert from 'node:assert/strict';
import { build } from 'esbuild';

const result = await build({
  entryPoints: ['src/shared/utils/formatters.ts'], bundle: true, platform: 'node',
  format: 'esm', write: false,
});
const source = result.outputFiles[0].text;
const { setDisplayPreferences, formatDate, formatDateTime, calendarDateKey } =
  await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

const general = {
  tenantId: 'tenant-a', timezone: 'UTC', dateFormat: 'YYYY-MM-DD',
  timeFormat: '24h', weekStartsOn: 'monday', defaultLanguage: 'en',
  fiscalCountry: 'Sri Lanka', enableBranchTimezones: false,
};
setDisplayPreferences(general);
assert.equal(formatDate('2026-01-01'), '2026-01-01');
assert.equal(formatDate('2026-01-01T00:30:00Z'), '2026-01-01');
assert.equal(calendarDateKey(new Date('2026-01-01T00:30:00Z')), '2026-01-01');
assert.match(formatDateTime('2026-01-01T00:30:00Z'), /^2026-01-01 00:30$/);

setDisplayPreferences({ ...general, timezone: 'America/New_York', dateFormat: 'DD/MM/YYYY', timeFormat: '12h' });
assert.equal(formatDate('2026-01-01T00:30:00Z'), '31/12/2025');
assert.equal(formatDate('2026-01-01'), '01/01/2026');
assert.equal(calendarDateKey(new Date('2026-01-01T00:30:00Z')), '2025-12-31');
assert.match(formatDateTime('2026-01-01T00:30:00Z'), /^31\/12\/2025 07:30 PM$/);

setDisplayPreferences({ ...general, enableBranchTimezones: true }, undefined, 'Asia/Colombo');
assert.equal(formatDate('2026-01-01T23:30:00Z'), '2026-01-02');
setDisplayPreferences({ ...general, enableBranchTimezones: false }, undefined, 'Asia/Colombo');
assert.equal(formatDate('2026-01-01T23:30:00Z'), '2026-01-01');
setDisplayPreferences();
console.log('General settings formatting QA passed.');
