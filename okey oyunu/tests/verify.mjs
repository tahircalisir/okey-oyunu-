import { runAllTests } from './verify-core.js';

const report = runAllTests();
for (const r of report.results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}: ${r.name}${r.error ? ' -> ' + r.error : ''}`);
}
console.log(`\nSummary: ${report.passed}/${report.total} passed, ${report.failed} failed`);
if (report.failed > 0) {
  process.exit(1);
}
