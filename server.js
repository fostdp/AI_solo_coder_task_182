const express = require('express');
const path = require('path');
const initSqlJs = require('sql.js');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 8080;

const dbDir = path.join(__dirname, 'data');
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
}

const dbPath = path.join(dbDir, 'phononic.db');

let db;

function saveDatabase() {
    const data = db.export();
    fs.writeFileSync(dbPath, Buffer.from(data));
}

function loadDatabase(SQL) {
    if (fs.existsSync(dbPath)) {
        const fileBuffer = fs.readFileSync(dbPath);
        db = new SQL.Database(fileBuffer);
    } else {
        db = new SQL.Database();
    }
}

function queryAll(sql, params = []) {
    const stmt = db.prepare(sql);
    if (params.length) stmt.bind(params);
    const results = [];
    while (stmt.step()) {
        results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
}

function queryOne(sql, params = []) {
    const rows = queryAll(sql, params);
    return rows.length > 0 ? rows[0] : null;
}

function execute(sql, params = []) {
    db.run(sql, params);
}

function initDatabase(SQL) {
    loadDatabase(SQL);

    db.run(`CREATE TABLE IF NOT EXISTS structures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        lattice_constant REAL NOT NULL,
        scatterer_density REAL NOT NULL,
        matrix_density REAL NOT NULL,
        fill_factor REAL NOT NULL,
        lattice_type TEXT DEFAULT 'square',
        scatterer_shape TEXT DEFAULT 'circle',
        avg_bandgap_width REAL,
        max_attenuation REAL,
        dos_min REAL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        structure_id INTEGER NOT NULL,
        frequency REAL NOT NULL,
        transmission REAL NOT NULL,
        attenuation REAL,
        dos REAL,
        band_gap_data TEXT
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS bandgaps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        structure_id INTEGER NOT NULL,
        gap_index INTEGER NOT NULL,
        start_freq REAL NOT NULL,
        end_freq REAL NOT NULL,
        center_freq REAL NOT NULL,
        width REAL NOT NULL,
        max_attenuation REAL NOT NULL,
        min_dos REAL,
        avg_dos REAL,
        type TEXT,
        edge_lower_freq REAL,
        edge_lower_attenuation REAL,
        edge_lower_dos REAL,
        edge_upper_freq REAL,
        edge_upper_attenuation REAL,
        edge_upper_dos REAL
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS optimizations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        target_freq_low REAL NOT NULL,
        target_freq_high REAL NOT NULL,
        min_bandgap_width REAL,
        best_structure_id INTEGER,
        best_bandgap_width REAL,
        best_attenuation REAL,
        searched_count INTEGER,
        status TEXT DEFAULT 'running',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    try { db.run(`ALTER TABLE snapshots ADD COLUMN dos REAL`); } catch (e) {}
    try { db.run(`ALTER TABLE structures ADD COLUMN name TEXT`); } catch (e) {}
    try { db.run(`ALTER TABLE structures ADD COLUMN lattice_type TEXT DEFAULT 'square'`); } catch (e) {}
    try { db.run(`ALTER TABLE structures ADD COLUMN scatterer_shape TEXT DEFAULT 'circle'`); } catch (e) {}
    try { db.run(`ALTER TABLE structures ADD COLUMN avg_bandgap_width REAL`); } catch (e) {}
    try { db.run(`ALTER TABLE structures ADD COLUMN max_attenuation REAL`); } catch (e) {}
    try { db.run(`ALTER TABLE structures ADD COLUMN dos_min REAL`); } catch (e) {}

    saveDatabase();
}

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/structures', (req, res) => {
    try {
        const rows = queryAll(`
            SELECT s.*,
                   (SELECT COUNT(*) FROM snapshots sp WHERE sp.structure_id = s.id) as snapshot_count
            FROM structures s
            ORDER BY s.created_at DESC
            LIMIT 50
        `);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/structures', (req, res) => {
    try {
        const { name, lattice_constant, scatterer_density, matrix_density, fill_factor,
                lattice_type, scatterer_shape, avg_bandgap_width, max_attenuation, dos_min } = req.body;
        if (lattice_constant == null || scatterer_density == null ||
            matrix_density == null || fill_factor == null) {
            return res.status(400).json({ error: '缺少必要参数' });
        }
        execute(
            `INSERT INTO structures (name, lattice_constant, scatterer_density, matrix_density,
                                     fill_factor, lattice_type, scatterer_shape,
                                     avg_bandgap_width, max_attenuation, dos_min)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [name || null, lattice_constant, scatterer_density, matrix_density, fill_factor,
             lattice_type || 'square', scatterer_shape || 'circle',
             avg_bandgap_width || null, max_attenuation || null, dos_min || null]
        );
        const row = queryOne('SELECT last_insert_rowid() as id');
        saveDatabase();
        res.json({ id: row.id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/structures/:id', (req, res) => {
    try {
        const existing = queryOne('SELECT id FROM structures WHERE id = ?', [req.params.id]);
        if (!existing) return res.status(404).json({ error: '未找到' });

        const { name, lattice_constant, scatterer_density, matrix_density, fill_factor,
                lattice_type, scatterer_shape, avg_bandgap_width, max_attenuation, dos_min } = req.body;

        execute(
            `UPDATE structures SET name=?, lattice_constant=?, scatterer_density=?,
                                   matrix_density=?, fill_factor=?, lattice_type=?,
                                   scatterer_shape=?, avg_bandgap_width=?, max_attenuation=?, dos_min=?
             WHERE id=?`,
            [name || null, lattice_constant, scatterer_density, matrix_density, fill_factor,
             lattice_type || 'square', scatterer_shape || 'circle',
             avg_bandgap_width || null, max_attenuation || null, dos_min || null, req.params.id]
        );
        saveDatabase();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/structures/:id', (req, res) => {
    try {
        const row = queryOne('SELECT * FROM structures WHERE id = ?', [req.params.id]);
        if (!row) return res.status(404).json({ error: '未找到' });
        res.json(row);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/structures/:id', (req, res) => {
    try {
        const existing = queryOne('SELECT id FROM structures WHERE id = ?', [req.params.id]);
        if (!existing) return res.status(404).json({ error: '未找到' });

        execute('DELETE FROM snapshots WHERE structure_id = ?', [req.params.id]);
        execute('DELETE FROM structures WHERE id = ?', [req.params.id]);
        saveDatabase();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/snapshots/:structureId', (req, res) => {
    try {
        const rows = queryAll(
            `SELECT id, frequency, transmission, attenuation, dos, band_gap_data
             FROM snapshots
             WHERE structure_id = ?
             ORDER BY frequency ASC`,
            [req.params.structureId]
        );
        rows.forEach(r => {
            if (r.band_gap_data) {
                try { r.band_gap_data = JSON.parse(r.band_gap_data); } catch (e) {}
            }
            if (r.attenuation == null) {
                r.attenuation = -10 * Math.log10(Math.max(0.001, r.transmission));
            }
        });
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/snapshots/:structureId', (req, res) => {
    try {
        const structureId = req.params.structureId;
        const exists = queryOne('SELECT id FROM structures WHERE id = ?', [structureId]);
        if (!exists) return res.status(404).json({ error: '结构不存在' });

        const { snapshots, band_gap_data, bandgaps } = req.body;
        if (!Array.isArray(snapshots)) {
            return res.status(400).json({ error: 'snapshots 应为数组' });
        }

        execute('DELETE FROM snapshots WHERE structure_id = ?', [structureId]);
        execute('DELETE FROM bandgaps WHERE structure_id = ?', [structureId]);

        const bgData = band_gap_data ? JSON.stringify(band_gap_data) : null;
        for (const snap of snapshots) {
            const att = snap.attenuation != null ? snap.attenuation :
                (-10 * Math.log10(Math.max(0.001, snap.transmission)));
            execute(
                `INSERT INTO snapshots (structure_id, frequency, transmission, attenuation, dos, band_gap_data)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [structureId, snap.frequency, snap.transmission, att, snap.dos || null, bgData]
            );
        }

        if (Array.isArray(bandgaps)) {
            for (let i = 0; i < bandgaps.length; i++) {
                const g = bandgaps[i];
                const type = g.center < (bandgaps[0] ? bandgaps[0].center * 0.8 : 0) ? 'local_resonance' : 'bragg';
                execute(
                    `INSERT INTO bandgaps (structure_id, gap_index, start_freq, end_freq, center_freq, width,
                                           max_attenuation, min_dos, avg_dos, type,
                                           edge_lower_freq, edge_lower_attenuation, edge_lower_dos,
                                           edge_upper_freq, edge_upper_attenuation, edge_upper_dos)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [structureId, i, g.start, g.end, g.center, g.width,
                     g.maxAttenuation || 0, g.minDos || null, g.avgDos || null, type,
                     g.edges?.lower?.frequency || g.start,
                     g.edges?.lower?.attenuation || 0,
                     g.edges?.lower?.dos || null,
                     g.edges?.upper?.frequency || g.end,
                     g.edges?.upper?.attenuation || 0,
                     g.edges?.upper?.dos || null]
                );
            }
        }

        saveDatabase();
        res.json({ success: true, count: snapshots.length, bandgaps: (bandgaps || []).length });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/bandgaps/:structureId', (req, res) => {
    try {
        const rows = queryAll(
            `SELECT * FROM bandgaps WHERE structure_id = ? ORDER BY start_freq ASC`,
            [req.params.structureId]
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/optimize', (req, res) => {
    try {
        const freqLow = parseFloat(req.query.freq_low) || 100000;
        const freqHigh = parseFloat(req.query.freq_high) || 300000;
        const minWidth = parseFloat(req.query.min_width) || 50000;
        const maxIter = parseInt(req.query.max_iter) || 50;

        const results = [];
        const best = { width: 0, attenuation: 0, params: null };

        for (let i = 0; i < maxIter; i++) {
            const a = 0.005 + Math.random() * 0.025;
            const f = 0.1 + Math.random() * 0.4;
            const rhoS = 2000 + Math.random() * 8000;
            const rhoM = 500 + Math.random() * 2500;

            const cT_S = 3200, cT_M = 1200;
            const rhoAvg = f * rhoS + (1 - f) * rhoM;
            const cTAvg = (f * rhoS * cT_S + (1 - f) * rhoM * cT_M) / rhoAvg;
            const Z_S = rhoS * cT_S, Z_M = rhoM * cT_M;
            const impedanceRatio = Math.max(Z_S, Z_M) / Math.min(Z_S, Z_M);
            const densityRatio = Math.max(rhoS, rhoM) / Math.min(rhoS, rhoM);

            const scatteringEff = f * (1 - f) * 4;
            const braggStrength = Math.min(0.95, scatteringEff * (1 + (impedanceRatio - 1) * 0.1));

            const bragg1 = cTAvg / (2 * a);
            const bragg2 = bragg1 * 2;
            const bragg3 = bragg1 * 3;

            let overlaps = 0, totalGapWidth = 0, maxAtten = 0;
            [bragg1, bragg2, bragg3].forEach((fb, idx) => {
                const width = fb * (0.08 + 0.22 * braggStrength * Math.exp(-idx * 0.2));
                const gapStart = fb - width * 0.8;
                const gapEnd = fb + width * 0.8;
                if (gapEnd > freqLow && gapStart < freqHigh) {
                    const overlap = Math.min(gapEnd, freqHigh) - Math.max(gapStart, freqLow);
                    overlaps += overlap;
                    totalGapWidth += width;
                    maxAtten = Math.max(maxAtten, 30 * braggStrength * Math.exp(-idx * 0.35));
                }
            });

            const score = overlaps + maxAtten * 200;

            results.push({
                params: { a, f, rhoS, rhoM },
                bragg1, bragg2, bragg3,
                totalGapWidth,
                overlapInTarget: overlaps,
                maxAttenuation: maxAtten,
                score
            });

            if (score > best.width) {
                best.width = score;
                best.attenuation = maxAtten;
                best.params = { a, f, rhoS, rhoM };
                best.braggs = [bragg1, bragg2, bragg3];
                best.overlap = overlaps;
            }
        }

        results.sort((a, b) => b.score - a.score);
        const top5 = results.slice(0, 5);

        res.json({
            target: { freqLow, freqHigh, minWidth },
            best: {
                ...best.params,
                bragg_frequencies: best.braggs,
                overlap_in_target_hz: best.overlap,
                max_attenuation_db: best.attenuation
            },
            recommendations: top5.map(r => ({
                ...r.params,
                bragg_frequencies: [r.bragg1, r.bragg2, r.bragg3],
                overlap_in_target_hz: r.overlapInTarget,
                max_attenuation_db: r.maxAttenuation,
                score: r.score
            })),
            searched: maxIter
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

initSqlJs().then(SQL => {
    initDatabase(SQL);
    app.listen(PORT, () => {
        console.log(`声子晶体隔振模拟服务器运行于 http://localhost:${PORT}`);
    });
}).catch(err => {
    console.error('初始化失败:', err);
    process.exit(1);
});
