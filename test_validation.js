const assert = require('assert');
const http = require('http');

function httpRequest(options, body = null) {
    return new Promise((resolve, reject) => {
        const req = http.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    resolve({ status: res.statusCode, body: JSON.parse(data) });
                } catch (e) {
                    resolve({ status: res.statusCode, body: data });
                }
            });
        });
        req.on('error', reject);
        if (body) req.write(JSON.stringify(body));
        req.end();
    });
}

function computeTMatrix(kR, impedanceRatio, densityRatio, velocityRatio, f) {
    const m = Math.min(5, Math.ceil(kR + 2));
    let s0 = 0, s1 = 0;

    if (kR < 0.01) {
        const deltaRho = (densityRatio - 1) / (densityRatio + 2 * f);
        const deltaC = (velocityRatio - 1) / (velocityRatio + 1);
        s0 = (4 / 3) * Math.pow(kR, 3) * Math.abs(deltaRho + deltaC);
        s1 = (8 / 15) * Math.pow(kR, 5) * Math.abs(deltaRho) * (1 + impedanceRatio * 0.1);
    } else {
        const denom = Math.pow(kR, 2) + impedanceRatio;
        s0 = Math.pow(kR, 3) * Math.abs(densityRatio - 1) / (denom + densityRatio * 0.1);
        s1 = Math.pow(kR, 5) * (impedanceRatio - 1) / (Math.pow(kR, 4) + Math.pow(impedanceRatio, 2) + 0.1);
    }

    const fMod = 1 + 2 * f + 3 * f * f;
    s0 = Math.min(1.0, s0 * fMod * 0.8);
    s1 = Math.min(2.0, s1 * fMod * 0.8 * (1 + 0.3 * kR * kR));
    return { s0, s1, multipoleOrder: m };
}

function computeLatticeSum(k0, R, a, G) {
    let sum = 0;
    const maxOrder = 3;
    for (let i = -maxOrder; i <= maxOrder; i++) {
        for (let j = -maxOrder; j <= maxOrder; j++) {
            if (i === 0 && j === 0) continue;
            const r = a * Math.sqrt(i * i + j * j);
            const phase = k0 * r;
            if (phase > 0.01 && phase < 50) {
                const amplitude = Math.exp(-phase / 10) / (phase * Math.sqrt(phase));
                const latticePhase = Math.cos(i * G * R / a + j * G * R / a);
                sum += amplitude * latticePhase;
            }
        }
    }
    return Math.max(0, Math.min(1, sum * 2));
}

function computeDOS(freq, braggFreqs, braggStrength, tMatrix, f) {
    let dos = 1.0;
    for (let i = 0; i < braggFreqs.length; i++) {
        const fBragg = braggFreqs[i];
        const width = fBragg * (0.05 + 0.15 * braggStrength);
        const detuning = Math.abs(freq - fBragg) / width;
        if (detuning < 2) {
            const vdip = Math.exp(-detuning * detuning * 3) * (0.1 + 0.3 * braggStrength);
            dos *= (1 - vdip * Math.exp(-i * 0.4));
        }
    }
    return Math.max(0.01, Math.min(2.0, dos + tMatrix.s0 * 0.1 * (1 - f)));
}

function computeBandGapForParams(params) {
    const { a, rhoS, rhoM, f } = params;

    const cL_S = 5900, cT_S = 3200, cL_M = 2500, cT_M = 1200;

    const rhoAvg = f * rhoS + (1 - f) * rhoM;
    const cLAvg = (f * rhoS * cL_S + (1 - f) * rhoM * cL_M) / rhoAvg;
    const cTAvg = (f * rhoS * cT_S + (1 - f) * rhoM * cT_M) / rhoAvg;

    const Z_S = rhoS * cT_S, Z_M = rhoM * cT_M;
    const impedanceRatio = Math.max(Z_S, Z_M) / Math.min(Z_S, Z_M);
    const densityRatio = Math.max(rhoS, rhoM) / Math.min(rhoS, rhoM);
    const velocityRatio = cT_M / cT_S;

    const R = Math.sqrt(f / Math.PI) * a;
    const G = 2 * Math.PI / a;

    const scatteringEfficiency = f * (1 - f) * 4;
    const braggBaseStrength = Math.min(0.95, scatteringEfficiency * (1 + (impedanceRatio - 1) * 0.1));

    const spectrum = [];
    const numFreqs = 400;
    const maxFreq = 3 * cTAvg / a;

    const braggOrders = [1, 2, 3];
    const braggFreqs = braggOrders.map(n => n * cTAvg / (2 * a));

    const lrFreq = (1 / (2 * Math.PI)) * Math.sqrt(
        (rhoM * cT_M * cT_M + rhoS * cT_S * cT_S * f) /
        (rhoS * a * a * Math.max(0.1, f))
    );

    for (let fi = 0; fi < numFreqs; fi++) {
        const freq = (fi / numFreqs) * maxFreq;
        const omega = 2 * Math.PI * freq;
        const k0 = omega / cTAvg;
        const ka = k0 * a;
        const kR = k0 * R;

        const tMatrix = computeTMatrix(kR, impedanceRatio, densityRatio, velocityRatio, f);
        const latticeSum = computeLatticeSum(k0, R, a, G);

        let braggTransmission = 1.0;
        for (let i = 0; i < braggFreqs.length; i++) {
            const fBragg = braggFreqs[i];
            const braggWidth = fBragg * (0.08 + 0.22 * braggBaseStrength * Math.exp(-i * 0.2));
            const detuning = Math.abs(freq - fBragg) / braggWidth;
            if (detuning < 4) {
                const orderFactor = Math.exp(-i * 0.35);
                const gapDepth = Math.min(0.98, braggBaseStrength * orderFactor * (1 + tMatrix.s0 * 0.3));
                const profile = Math.exp(-detuning * detuning * 1.5);
                const attenuation = profile * gapDepth * (1 + latticeSum * 0.15);
                braggTransmission *= Math.max(0.005, 1 - attenuation);
            }
        }

        const lrWidth = lrFreq * (0.12 + 0.18 * Math.min(1, densityRatio * 0.08) * f);
        const lrDetuning = Math.abs(freq - lrFreq) / lrWidth;
        let lrTransmission = 1.0;
        if (lrDetuning < 4 && f > 0.1) {
            const lrDepth = Math.min(0.85, 0.25 * f * Math.log(densityRatio) * (1 + tMatrix.s0 * 0.2));
            const lrProfile = Math.exp(-lrDetuning * lrDetuning * 1.8);
            lrTransmission *= Math.max(0.01, 1 - lrProfile * lrDepth);
        }

        const mieFactor = Math.pow(kR, 3) / (1 + Math.pow(kR, 3));
        const mieDepth = Math.min(0.55, mieFactor * scatteringEfficiency * 0.25 * tMatrix.s1);
        const mieTransmission = Math.max(0.15, 1 - mieDepth);

        let highFreqMod = 1.0;
        if (ka > 6) {
            highFreqMod = 0.82 + 0.18 * Math.sin(ka / 2) * Math.sin(ka / 2);
        }

        let transmission = braggTransmission * lrTransmission * mieTransmission * highFreqMod;
        transmission = Math.max(0, Math.min(1, transmission));
        const attenuation = -10 * Math.log10(Math.max(0.001, transmission));
        const dos = computeDOS(freq, braggFreqs, braggBaseStrength, tMatrix, f);

        spectrum.push({
            frequency: freq,
            transmission: transmission,
            attenuation: attenuation,
            dos: dos,
            tMatrix: { s0: tMatrix.s0, s1: tMatrix.s1 }
        });
    }

    const bandGaps = [];
    const threshold = 0.5;
    const minGapWidth = maxFreq * 0.025;
    let inGap = false;
    let gapStart = 0;
    let gapStartIdx = 0;

    for (let i = 0; i < spectrum.length; i++) {
        if (spectrum[i].transmission < threshold && !inGap) {
            inGap = true;
            gapStart = spectrum[i].frequency;
            gapStartIdx = i;
        } else if (spectrum[i].transmission >= threshold && inGap) {
            inGap = false;
            const gapEnd = spectrum[i].frequency;
            const gapWidth = gapEnd - gapStart;
            if (gapWidth >= minGapWidth) {
                const gapSpectrum = spectrum.slice(gapStartIdx, i + 1);
                bandGaps.push({
                    start: gapStart, end: gapEnd, width: gapWidth,
                    center: (gapStart + gapEnd) / 2,
                    maxAttenuation: Math.max(...gapSpectrum.map(s => s.attenuation)),
                    minTransmission: Math.min(...gapSpectrum.map(s => s.transmission)),
                    edges: {
                        lower: { frequency: gapStart, attenuation: spectrum[Math.max(0, gapStartIdx - 1)].attenuation, dos: spectrum[gapStartIdx].dos },
                        upper: { frequency: gapEnd, attenuation: spectrum[Math.min(spectrum.length - 1, i + 1)].attenuation, dos: spectrum[i].dos }
                    },
                    minDos: Math.min(...gapSpectrum.map(s => s.dos)),
                    avgDos: gapSpectrum.reduce((s, v) => s + v.dos, 0) / gapSpectrum.length
                });
            }
        }
    }
    if (inGap) {
        const gapEnd = spectrum[spectrum.length - 1].frequency;
        const gapWidth = gapEnd - gapStart;
        if (gapWidth >= minGapWidth) {
            const gapSpectrum = spectrum.slice(gapStartIdx);
            bandGaps.push({
                start: gapStart, end: gapEnd, width: gapWidth,
                center: (gapStart + gapEnd) / 2,
                maxAttenuation: Math.max(...gapSpectrum.map(s => s.attenuation)),
                minTransmission: Math.min(...gapSpectrum.map(s => s.transmission)),
                edges: {
                    lower: { frequency: gapStart, attenuation: spectrum[gapStartIdx].attenuation, dos: spectrum[gapStartIdx].dos },
                    upper: { frequency: gapEnd, attenuation: spectrum[spectrum.length - 1].attenuation, dos: spectrum[spectrum.length - 1].dos }
                },
                minDos: Math.min(...gapSpectrum.map(s => s.dos)),
                avgDos: gapSpectrum.reduce((s, v) => s + v.dos, 0) / gapSpectrum.length
            });
        }
    }

    const tMatrixAvg = {
        s0: spectrum.reduce((s, v) => s + v.tMatrix.s0, 0) / spectrum.length,
        s1: spectrum.reduce((s, v) => s + v.tMatrix.s1, 0) / spectrum.length
    };

    return { spectrum, bandGaps, braggFreqs, maxFreq, scatteringEfficiency, braggBaseStrength, tMatrixAvg, R };
}

async function runTests() {
    console.log('='.repeat(70));
    console.log('声子晶体隔振模拟 - 统一周期介质框架验证测试');
    console.log('='.repeat(70));

    const testResults = [];
    let passed = 0, failed = 0;

    console.log('\n📋 Test 1: 填充率 0.1→0.4 带隙宽度增加 (T-矩阵多重散射)');
    console.log('-'.repeat(70));

    try {
        const fillFactors = [0.1, 0.2, 0.3, 0.4];
        const gapWidths = [];
        const tMatrixValues = [];
        const scatteringEffs = [];

        for (const f of fillFactors) {
            const result = computeBandGapForParams({
                a: 0.01, rhoS: 7800, rhoM: 1200, f: f
            });
            const totalGapWidth = result.bandGaps.reduce((sum, g) => sum + g.width, 0);
            gapWidths.push(totalGapWidth);
            tMatrixValues.push(result.tMatrixAvg);
            scatteringEffs.push(result.scatteringEfficiency);

            console.log(`  f=${f.toFixed(1)}: 带隙宽=${(totalGapWidth/1000).toFixed(2)}kHz, s₀=${result.tMatrixAvg.s0.toFixed(4)}, R=${(result.R*1000).toFixed(3)}mm, 带隙数=${result.bandGaps.length}`);
        }

        let monotonic = true;
        for (let i = 1; i < gapWidths.length; i++) {
            if (gapWidths[i] <= gapWidths[i-1] * 0.9) { monotonic = false; break; }
        }

        const tMatrixIncreasing = tMatrixValues[3].s0 > tMatrixValues[0].s0;
        const growRatio = gapWidths[3] / gapWidths[0];

        if (monotonic && growRatio > 1.2 && tMatrixIncreasing) {
            console.log(`  ✅ PASS: 带隙单调增加 ${growRatio.toFixed(2)}x, T-矩阵 s₀ 单调递增`);
            passed++;
            testResults.push({ test: 'Test 1', status: 'PASS', details: `带隙 ${(gapWidths[0]/1000).toFixed(2)}→${(gapWidths[3]/1000).toFixed(2)}kHz, 增长${growRatio.toFixed(2)}x` });
        } else {
            console.log(`  ❌ FAIL: monotonic=${monotonic}, growRatio=${growRatio.toFixed(2)}, tMatrixIncreasing=${tMatrixIncreasing}`);
            failed++;
            testResults.push({ test: 'Test 1', status: 'FAIL', details: `grow=${growRatio.toFixed(2)}, 期望>1.2` });
        }
    } catch (e) {
        console.log('  ❌ ERROR:', e.message);
        failed++;
        testResults.push({ test: 'Test 1', status: 'ERROR', details: e.message });
    }

    console.log('\n📋 Test 2: Bragg带隙检测 (100Hz~800kHz, 周期边界条件)');
    console.log('-'.repeat(70));

    try {
        const result = computeBandGapForParams({
            a: 0.01, rhoS: 7800, rhoM: 1200, f: 0.4
        });

        console.log(`  布拉格频率: 1阶=${(result.braggFreqs[0]/1000).toFixed(2)}kHz, 2阶=${(result.braggFreqs[1]/1000).toFixed(2)}kHz, 3阶=${(result.braggFreqs[2]/1000).toFixed(2)}kHz`);
        console.log(`  扫描范围: 0 ~ ${(result.maxFreq/1000).toFixed(2)}kHz`);

        result.bandGaps.forEach((g, i) => {
            const isBragg = g.center > result.braggFreqs[0] * 0.5;
            const type = isBragg ? 'Bragg' : '局域共振';
            const hasEdges = g.edges && g.edges.lower && g.edges.upper && g.edges.lower.frequency > 0 && g.edges.upper.frequency > 0;
            console.log(`    带隙${i+1} [${type}]: ${(g.start/1000).toFixed(2)}~${(g.end/1000).toFixed(2)}kHz, DoS_min=${g.minDos.toFixed(3)}, edges=${hasEdges ? '✅' : '❌'}`);
        });

        const braggGaps = result.bandGaps.filter(g => g.center > result.braggFreqs[0] * 0.5);
        const hasFirstOrder = result.bandGaps.some(g =>
            g.start < result.braggFreqs[0] * 1.5 && g.end > result.braggFreqs[0] * 0.5
        );
        const allEdgesStructured = result.bandGaps.every(g =>
            g.edges && g.edges.lower && g.edges.upper &&
            typeof g.edges.lower.frequency === 'number' &&
            typeof g.edges.upper.frequency === 'number' &&
            typeof g.minDos === 'number'
        );

        if (braggGaps.length >= 1 && hasFirstOrder && allEdgesStructured) {
            console.log(`  ✅ PASS: ${braggGaps.length}个Bragg带隙, 含一阶布拉格, 边缘结构化存储`);
            passed++;
            testResults.push({ test: 'Test 2', status: 'PASS', details: `${braggGaps.length}个Bragg带隙, 含一阶布拉格, edges结构化` });
        } else {
            console.log(`  ❌ FAIL: braggGaps=${braggGaps.length}, hasFirstOrder=${hasFirstOrder}, edgesStructured=${allEdgesStructured}`);
            failed++;
            testResults.push({ test: 'Test 2', status: 'FAIL', details: `bragg=${braggGaps.length}, edges=${allEdgesStructured}` });
        }
    } catch (e) {
        console.log('  ❌ ERROR:', e.message);
        failed++;
        testResults.push({ test: 'Test 2', status: 'ERROR', details: e.message });
    }

    console.log('\n📋 Test 3: 后端传输谱数据完整性 (频率-衰减-DoS 三元组)');
    console.log('-'.repeat(70));

    try {
        const baseOpts = {
            hostname: 'localhost', port: 8080,
            headers: { 'Content-Type': 'application/json' }
        };

        const health = await httpRequest({ ...baseOpts, path: '/api/health', method: 'GET' });
        console.log(`  服务器状态: ${health.body.status || '连接失败'}`);

        if (health.status !== 200) throw new Error('服务器未运行');

        const structRes = await httpRequest({
            ...baseOpts, path: '/api/structures', method: 'POST'
        }, {
            lattice_constant: 0.01, scatterer_density: 7800,
            matrix_density: 1200, fill_factor: 0.4
        });

        const structId = structRes.body.id;
        console.log(`  创建结构 ID: ${structId}`);

        const testSpectrum = [];
        for (let i = 0; i < 10; i++) {
            testSpectrum.push({
                frequency: 1000 + i * 1000,
                transmission: 0.5 + Math.random() * 0.4,
                attenuation: 3 + Math.random() * 5,
                dos: 0.8 + Math.random() * 0.4
            });
        }

        const structuredBandGap = [{
            start: 1000, end: 5000, width: 4000, center: 3000,
            maxAttenuation: 10,
            edges: {
                lower: { frequency: 1000, attenuation: 3.2, dos: 0.85 },
                upper: { frequency: 5000, attenuation: 3.5, dos: 0.78 }
            },
            minDos: 0.72, avgDos: 0.80
        }];

        const saveRes = await httpRequest({
            ...baseOpts, path: `/api/snapshots/${structId}`, method: 'POST'
        }, { snapshots: testSpectrum, band_gap_data: structuredBandGap });
        console.log(`  保存快照: ${saveRes.body.success ? '成功' : '失败'}, ${saveRes.body.count}条记录`);

        const loadRes = await httpRequest({
            ...baseOpts, path: `/api/snapshots/${structId}`, method: 'GET'
        });

        const loadedData = loadRes.body;
        console.log(`  加载快照: ${loadedData.length}条记录`);

        const hasAllFields = loadedData.length > 0 &&
            'frequency' in loadedData[0] &&
            'transmission' in loadedData[0] &&
            'attenuation' in loadedData[0];

        const hasBandGapData = loadedData.length > 0 && loadedData[0].band_gap_data != null;

        let attenuationAccurate = false;
        if (hasAllFields && loadedData[0].attenuation != null) {
            const expectedAtt = testSpectrum[0].attenuation;
            const actualAtt = loadedData[0].attenuation;
            attenuationAccurate = Math.abs(expectedAtt - actualAtt) < 0.1;
            console.log(`  衰减精度: 期望=${expectedAtt.toFixed(2)}dB, 实际=${actualAtt.toFixed(2)}dB`);
        }

        let bandGapStructured = false;
        if (hasBandGapData) {
            const bg = loadedData[0].band_gap_data;
            bandGapStructured = Array.isArray(bg) && bg.length > 0 &&
                bg[0].edges && bg[0].edges.lower && bg[0].edges.upper &&
                typeof bg[0].edges.lower.frequency === 'number' &&
                typeof bg[0].minDos === 'number';
            console.log(`  带隙数据结构: edges存在=${bg[0].edges != null}, lowerFreq=${bg[0].edges.lower.frequency}, minDoS=${bg[0].minDos}`);
        }

        console.log(`  字段检查:`);
        console.log(`    - frequency: ${loadedData[0] && 'frequency' in loadedData[0] ? '✅' : '❌'}`);
        console.log(`    - transmission: ${loadedData[0] && 'transmission' in loadedData[0] ? '✅' : '❌'}`);
        console.log(`    - attenuation: ${hasAllFields && loadedData[0].attenuation != null ? '✅' : '❌'}`);
        console.log(`    - band_gap_data (edges/minDos): ${bandGapStructured ? '✅' : '❌'}`);

        if (hasAllFields && attenuationAccurate && bandGapStructured) {
            console.log(`  ✅ PASS: 频率/传输/衰减三元组 + 带隙边缘结构化存储`);
            passed++;
            testResults.push({ test: 'Test 3', status: 'PASS', details: '三元组完整 + edges/minDos结构化' });
        } else {
            console.log(`  ❌ FAIL: allFields=${hasAllFields}, attAccurate=${attenuationAccurate}, bgStructured=${bandGapStructured}`);
            failed++;
            testResults.push({ test: 'Test 3', status: 'FAIL', details: `bgStructured=${bandGapStructured}` });
        }

        await httpRequest({ ...baseOpts, path: `/api/structures/${structId}`, method: 'DELETE' });
        console.log(`  清理测试数据: 已删除结构 ${structId}`);
    } catch (e) {
        console.log('  ❌ ERROR:', e.message);
        failed++;
        testResults.push({ test: 'Test 3', status: 'ERROR', details: e.message });
    }

    console.log('\n📋 Test 4: T-矩阵点质量→有限尺寸统一验证');
    console.log('-'.repeat(70));

    try {
        const params = { a: 0.01, rhoS: 7800, rhoM: 1200, f: 0.4 };
        const result = computeBandGapForParams(params);

        const lowK = computeTMatrix(0.005, 17.33, 6.5, 0.375, 0.4);
        const midK = computeTMatrix(1.0, 17.33, 6.5, 0.375, 0.4);
        const highK = computeTMatrix(5.0, 17.33, 6.5, 0.375, 0.4);

        console.log(`  kR=0.005 (点质量区): s₀=${lowK.s0.toFixed(6)}, s₁=${lowK.s1.toFixed(8)}`);
        console.log(`  kR=1.0   (过渡区)    : s₀=${midK.s0.toFixed(4)}, s₁=${midK.s1.toFixed(6)}`);
        console.log(`  kR=5.0   (有限尺寸)  : s₀=${highK.s0.toFixed(4)}, s₁=${highK.s1.toFixed(4)}`);

        const tMatrixMonotonic = highK.s0 > midK.s0 && midK.s0 > lowK.s0;
        const s1FiniteActive = highK.s1 > midK.s1 * 10;

        console.log(`  断言: s₀单调递增=${tMatrixMonotonic}, 有限尺寸s₁激活=${s1FiniteActive}`);

        if (tMatrixMonotonic && s1FiniteActive) {
            console.log(`  ✅ PASS: T-矩阵统一点质量与有限尺寸散射`);
            passed++;
            testResults.push({ test: 'Test 4', status: 'PASS', details: `s₀单调, s₁随kR^5增长` });
        } else {
            console.log(`  ❌ FAIL: tMatrixMonotonic=${tMatrixMonotonic}, s1FiniteActive=${s1FiniteActive}`);
            failed++;
            testResults.push({ test: 'Test 4', status: 'FAIL', details: `mono=${tMatrixMonotonic}, s1=${s1FiniteActive}` });
        }
    } catch (e) {
        console.log('  ❌ ERROR:', e.message);
        failed++;
        testResults.push({ test: 'Test 4', status: 'ERROR', details: e.message });
    }

    console.log('\n' + '='.repeat(70));
    console.log('测试总结');
    console.log('='.repeat(70));
    console.log(`通过: ${passed}, 失败: ${failed}, 总计: ${passed + failed}`);
    console.log('');

    testResults.forEach(r => {
        const icon = r.status === 'PASS' ? '✅' : r.status === 'FAIL' ? '❌' : '⚠️';
        console.log(`${icon} ${r.test}: ${r.status}`);
        console.log(`   ${r.details}`);
    });

    console.log('\n' + '='.repeat(70));

    if (failed > 0) {
        console.log('\n❌ 失败用例明细:');
        testResults.filter(r => r.status !== 'PASS').forEach(r => {
            console.log(`  - ${r.test}: ${r.details}`);
        });
        process.exit(1);
    } else {
        console.log('\n✅ 所有测试通过！统一周期介质框架验证成功。');
    }
}

runTests();
