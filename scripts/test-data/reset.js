'use strict';

const { runCleanup } = require('./cleanup');
const { runSeed } = require('./seed');

async function runReset() {
    await runCleanup();
    await runSeed();
}

if (require.main === module) {
    runReset()
        .then(() => process.exit(0))
        .catch((err) => {
            console.error('[test-data:reset] FAILED:', err);
            process.exit(1);
        });
}

module.exports = { runReset };
