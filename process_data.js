/* ================================================================
   process_data.js
   Government Suits (Claims Against Crown) Dashboard - Data Compiler

   Run from the "GovtSuits" folder:
       node process_data.js

   Reads:
       GovtSuitsData.csv      - raw claims records
       GovtSuitsMapped.csv    - department/portfolio mappings

   Writes:
       data.json              - optimised JSON used by the dashboard
   ================================================================ */

'use strict';

const fs   = require('fs');
const path = require('path');
const rl   = require('readline');

const DIR       = __dirname;
const DATA_CSV  = path.join(DIR, 'GovtSuitsData.csv');
const MAP_CSV   = path.join(DIR, 'GovtSuitsMapped.csv');
const OUT_JSON  = path.join(DIR, 'data.json');

function parseCSVLine(line) {
    const parts = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"') {
            if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
            else inQ = !inQ;
        } else if (c === ',' && !inQ) {
            parts.push(cur.trim());
            cur = '';
        } else {
            cur += c;
        }
    }
    parts.push(cur.trim());
    return parts;
}

function intern(val, list, map) {
    const key = (val || '').trim();
    if (map[key] !== undefined) return map[key];
    const idx = list.length;
    list.push(key);
    map[key] = idx;
    return idx;
}

// --- Load Mapping ---
if (!fs.existsSync(MAP_CSV)) {
    console.error('ERROR: ' + MAP_CSV + ' not found.');
    process.exit(1);
}

const deptNbrToName      = {};
const deptNbrToPortfolio = {};

const mapLines = fs.readFileSync(MAP_CSV, 'utf8').split(/\r?\n/);
for (const raw of mapLines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const p = parseCSVLine(line);
    if (p.length < 2) continue;
    const table = p[0];
    if (table === 'Department') {
        if (p.length >= 5 && p[1] && p[2]) {
            deptNbrToName[p[1]]      = p[2];
            deptNbrToPortfolio[p[1]] = p[4] || 'Unknown Portfolio';
        }
    }
}

console.log('Loaded ' + Object.keys(deptNbrToName).length + ' department mappings');

// --- String pools ---
const claimTypes  = [], ctMap   = {};
const payees      = [], payMap  = {};
const holders     = [], holMap  = {};
const depts       = [], deptMap = {};
const portfolios  = [], portMap = {};

intern('Unknown', claimTypes, ctMap);
intern('Unknown', payees,     payMap);
intern('Unknown', holders,    holMap);
intern('Unknown', depts,      deptMap);
intern('Unknown', portfolios, portMap);

// --- Read Data ---
if (!fs.existsSync(DATA_CSV)) {
    console.error('ERROR: ' + DATA_CSV + ' not found.');
    process.exit(1);
}

console.log('Reading ' + DATA_CSV + ' ...');

// Columns: Year, Dept-nbr_No-min, Claim Type, Holder-in-trust, Payee, Amount
const reader  = rl.createInterface({ input: fs.createReadStream(DATA_CSV, { encoding: 'latin1' }), crlfDelay: Infinity });
const records = [];
let lineNum   = 0;
let minYear   = 9999, maxYear = 0;

reader.on('line', line => {
    lineNum++;
    if (lineNum === 1) return;  // skip header
    if (!line.trim()) return;
    const p = parseCSVLine(line);
    if (p.length < 5) return;

    const year      = parseInt(p[0], 10) || 0;
    const deptNbr   = (p[1] || '').trim();
    const claimText = (p[2] || '').trim();
    const holderTxt = (p[3] || '').trim();
    const payeeTxt  = (p[4] || '').trim();
    const amount    = parseFloat(p[5]) || 0;

    if (year < 2000 || year > 2100) return;  // guard

    if (year < minYear) minYear = year;
    if (year > maxYear) maxYear = year;

    const deptName  = deptNbrToName[deptNbr]       || ('Dept ' + deptNbr);
    const portName  = deptNbrToPortfolio[deptNbr]  || 'Unknown Portfolio';

    records.push([
        year,
        intern(claimText, claimTypes, ctMap),
        intern(holderTxt, holders,    holMap),
        intern(payeeTxt,  payees,     payMap),
        intern(deptName,  depts,      deptMap),
        intern(portName,  portfolios, portMap),
        amount
    ]);
});

reader.on('close', () => {
    console.log('Processed ' + records.length.toLocaleString() + ' records.');

    const db = {
        meta: {
            title:       'Payments of Claims against the Crown as per Public Accounts of Canada',
            source:      'https://open.canada.ca/data/en/dataset/d7ea1810-69d6-4934-a5ad-1cfdce27d45b/resource/d50350dd-6a48-4f41-814f-62d28cd65b3f',
            generatedAt: new Date().toISOString(),
            recordCount: records.length,
            minYear,
            maxYear
        },
        claimTypes,
        holders,
        payees,
        depts,
        portfolios,
        records
        // records columns: [year, claimTypeIdx, holderIdx, payeeIdx, deptIdx, portfolioIdx, amount]
    };

    console.log('Writing data.json ...');
    fs.writeFileSync(OUT_JSON, JSON.stringify(db));

    const mb = (fs.statSync(OUT_JSON).size / 1024 / 1024).toFixed(2);
    console.log('\nDone! data.json is ' + mb + ' MB');
    console.log('  Claim Types:  ' + claimTypes.length);
    console.log('  Payees:       ' + payees.length);
    console.log('  Holders:      ' + holders.length);
    console.log('  Departments:  ' + depts.length);
    console.log('  Portfolios:   ' + portfolios.length);
    console.log('  Records:      ' + records.length.toLocaleString());
    console.log('  Year range:   ' + minYear + ' - ' + maxYear);
});
