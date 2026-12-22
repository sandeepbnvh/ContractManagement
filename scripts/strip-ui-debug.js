'use strict';

const fs = require('node:fs');
const path = require('node:path');

const distDir = path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'dist');

function clean(dir) {
    if (!fs.existsSync(dir)) return;
    let removed = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            removed += clean(full);
            continue;
        }
        if (
            entry.name.endsWith('.map') ||
            entry.name.includes('-dbg.') ||
            entry.name === '.DS_Store'
        ) {
            fs.unlinkSync(full);
            removed++;
            continue;
        }
        if (entry.name.endsWith('.js')) {
            const content = fs.readFileSync(full, 'utf8');
            const stripped = content.replace(/\r?\n?\/\/# sourceMappingURL=.*$/gm, '');
            if (stripped !== content) {
                fs.writeFileSync(full, stripped, 'utf8');
            }
        }
    }
    return removed;
}

const count = clean(distDir);
console.log(`Stripped ${count} debug/source-map files from dist/`);
