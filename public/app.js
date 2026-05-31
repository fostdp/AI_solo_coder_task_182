class PhononicSimulator {
    constructor() {
        this.structureCanvas = document.getElementById('structureCanvas');
        this.structureCtx = this.structureCanvas.getContext('2d');
        this.spectrumCanvas = document.getElementById('spectrumCanvas');
        this.spectrumCtx = this.spectrumCanvas.getContext('2d');
        this.compareCanvas = document.getElementById('compareCanvas');
        this.compareCtx = this.compareCanvas.getContext('2d');

        this.params = {
            latticeConstant: 0.010,
            scattererDensity: 7800,
            matrixDensity: 1200,
            fillFactor: 0.40,
            waveFrequency: 5000,
            waveAmplitude: 1.0,
            animSpeed: 1.0,
            showArrows: true
        };

        this.state = {
            isAnimating: false,
            animationFrame: null,
            time: 0,
            bandGaps: null,
            spectrum: null,
            currentStructureId: null,
            currentStructureName: '',
            selectedStructures: [],
            compareData: [],
            libraryStructures: []
        };

        this.waveField = null;
        this.gridSize = 80;

        this.compareColors = [
            '#00d4ff', '#ff6b6b', '#4ecdc4', '#ffd93d',
            '#6c5ce7', '#fd79a8', '#00b894', '#e17055'
        ];

        this.init();
    }

    init() {
        this.bindEvents();
        this.updateParamDisplays();
        this.drawStructure();
        this.drawEmptySpectrum();
        this.initWaveField();
        this.refreshLibrary();
    }

    bindEvents() {
        const paramMap = {
            latticeConstant: { el: 'latticeVal', fmt: v => `${v.toFixed(3)} m` },
            scattererDensity: { el: 'scattererDensityVal', fmt: v => `${v.toFixed(0)} kg/m³` },
            matrixDensity: { el: 'matrixDensityVal', fmt: v => `${v.toFixed(0)} kg/m³` },
            fillFactor: { el: 'fillFactorVal', fmt: v => v.toFixed(2) },
            waveFrequency: { el: 'frequencyVal', fmt: v => `${v.toFixed(0)} Hz` },
            waveAmplitude: { el: 'amplitudeVal', fmt: v => v.toFixed(1) },
            animSpeed: { el: 'speedVal', fmt: v => `${v.toFixed(1)}x` },
            optFreqLow: { el: 'optFreqLowVal', fmt: v => `${v.toFixed(0)} kHz` },
            optFreqHigh: { el: 'optFreqHighVal', fmt: v => `${v.toFixed(0)} kHz` },
            optIter: { el: 'optIterVal', fmt: v => `${v.toFixed(0)}` }
        };

        Object.keys(paramMap).forEach(key => {
            const input = document.getElementById(key);
            if (!input) return;
            const display = document.getElementById(paramMap[key].el);
            input.addEventListener('input', () => {
                this.params[key] = parseFloat(input.value);
                if (display) display.textContent = paramMap[key].fmt(this.params[key]);
                if (['latticeConstant', 'scattererDensity', 'matrixDensity', 'fillFactor'].includes(key)) {
                    this.drawStructure();
                    this.initWaveField();
                }
            });
        });

        document.getElementById('showArrows').addEventListener('change', (e) => {
            this.params.showArrows = e.target.checked;
        });

        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
                btn.classList.add('active');
                document.querySelector(`[data-tab-content="${btn.dataset.tab}"]`).classList.add('active');
                if (btn.dataset.tab === 'library') this.refreshLibrary();
                if (btn.dataset.tab === 'compare') this.refreshCompareList();
            });
        });

        document.getElementById('btnCompute').addEventListener('click', () => this.computeBandGap());
        document.getElementById('btnAnimate').addEventListener('click', () => this.startAnimation());
        document.getElementById('btnStop').addEventListener('click', () => this.stopAnimation());
        document.getElementById('btnSaveStructure').addEventListener('click', () => this.saveCurrentStructure());
        document.getElementById('btnSaveSnapshot').addEventListener('click', () => this.saveSnapshot());
        document.getElementById('btnRefreshLibrary').addEventListener('click', () => this.refreshLibrary());
        document.getElementById('btnDeleteSelected').addEventListener('click', () => this.deleteSelectedStructures());
        document.getElementById('btnRunOptimize').addEventListener('click', () => this.runOptimization());
        document.getElementById('btnRefreshCompare').addEventListener('click', () => this.refreshCompareList());
        document.getElementById('btnClearCompare').addEventListener('click', () => this.clearCompare());
        document.getElementById('btnCompareShow').addEventListener('click', () => this.showComparison());
    }

    updateParamDisplays() {
        document.getElementById('latticeVal').textContent = `${this.params.latticeConstant.toFixed(3)} m`;
        document.getElementById('scattererDensityVal').textContent = `${this.params.scattererDensity.toFixed(0)} kg/m³`;
        document.getElementById('matrixDensityVal').textContent = `${this.params.matrixDensity.toFixed(0)} kg/m³`;
        document.getElementById('fillFactorVal').textContent = this.params.fillFactor.toFixed(2);
        document.getElementById('frequencyVal').textContent = `${this.params.waveFrequency.toFixed(0)} Hz`;
        document.getElementById('amplitudeVal').textContent = this.params.waveAmplitude.toFixed(1);
        document.getElementById('speedVal').textContent = `${this.params.animSpeed.toFixed(1)}x`;
        document.getElementById('optFreqLowVal').textContent = `${this.params.optFreqLow || 100} kHz`;
        document.getElementById('optFreqHighVal').textContent = `${this.params.optFreqHigh || 300} kHz`;
        document.getElementById('optIterVal').textContent = `${this.params.optIter || 50}`;
    }

    drawStructure() {
        const ctx = this.structureCtx;
        const W = this.structureCanvas.width;
        const H = this.structureCanvas.height;

        ctx.fillStyle = '#0a0a1a';
        ctx.fillRect(0, 0, W, H);

        const a = this.params.latticeConstant;
        const f = this.params.fillFactor;
        const scattererRadius = Math.sqrt(f / Math.PI) * a * 1000 * 10;

        const pixelLattice = Math.max(30, Math.min(80, a * 8000));
        const cols = Math.ceil(W / pixelLattice) + 2;
        const rows = Math.ceil(H / pixelLattice) + 2;

        const offsetX = (W - (cols - 1) * pixelLattice) / 2;
        const offsetY = (H - (rows - 1) * pixelLattice) / 2;

        ctx.fillStyle = '#2d3748';
        for (let i = 0; i < cols; i++) {
            for (let j = 0; j < rows; j++) {
                const x = offsetX + i * pixelLattice;
                const y = offsetY + j * pixelLattice;
                ctx.fillRect(x - pixelLattice / 2, y - pixelLattice / 2, pixelLattice, pixelLattice);
            }
        }

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 1;
        for (let i = 0; i <= cols; i++) {
            ctx.beginPath();
            ctx.moveTo(offsetX + i * pixelLattice - pixelLattice / 2, 0);
            ctx.lineTo(offsetX + i * pixelLattice - pixelLattice / 2, H);
            ctx.stroke();
        }
        for (let j = 0; j <= rows; j++) {
            ctx.beginPath();
            ctx.moveTo(0, offsetY + j * pixelLattice - pixelLattice / 2);
            ctx.lineTo(W, offsetY + j * pixelLattice - pixelLattice / 2);
            ctx.stroke();
        }

        const densityRatio = this.params.scattererDensity / this.params.matrixDensity;
        const hue = Math.max(0, Math.min(360, (densityRatio - 1) * 30));

        for (let i = 0; i < cols; i++) {
            for (let j = 0; j < rows; j++) {
                const cx = offsetX + i * pixelLattice;
                const cy = offsetY + j * pixelLattice;
                const r = Math.min(scattererRadius, pixelLattice * 0.45);

                const gradient = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 0, cx, cy, r);
                gradient.addColorStop(0, `hsla(${hue}, 80%, 65%, 1)`);
                gradient.addColorStop(0.7, `hsla(${hue}, 70%, 45%, 1)`);
                gradient.addColorStop(1, `hsla(${hue}, 60%, 30%, 1)`);

                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.fillStyle = gradient;
                ctx.fill();

                ctx.strokeStyle = `hsla(${hue}, 90%, 70%, 0.5)`;
                ctx.lineWidth = 2;
                ctx.stroke();
            }
        }

        if (this.waveField && this.state.isAnimating) {
            this.drawWaveOverlay(ctx, W, H, offsetX, offsetY, pixelLattice, cols, rows);
        }
    }

    drawWaveOverlay(ctx, W, H, offsetX, offsetY, pixelLattice, cols, rows) {
        const imgData = ctx.getImageData(0, 0, W, H);
        const data = imgData.data;

        for (let i = 0; i < this.waveField.length; i++) {
            for (let j = 0; j < this.waveField[i].length; j++) {
                const val = this.waveField[i][j] * this.params.waveAmplitude;
                const x = Math.floor(offsetX + i * pixelLattice / cols);
                const y = Math.floor(offsetY + j * pixelLattice / rows);

                if (x >= 0 && x < W && y >= 0 && y < H) {
                    const intensity = (val + 1) / 2;
                    const r = Math.floor(intensity * 255);
                    const g = Math.floor(100 + intensity * 100);
                    const b = Math.floor(255 - intensity * 100);

                    const idx = (y * W + x) * 4;
                    data[idx] = (data[idx] + r) / 2;
                    data[idx + 1] = (data[idx + 1] + g) / 2;
                    data[idx + 2] = (data[idx + 2] + b) / 2;
                }
            }
        }

        ctx.putImageData(imgData, 0, 0);

        if (this.params.showArrows) {
            this.drawVibrationArrows(ctx, offsetX, offsetY, pixelLattice, cols, rows);
        }
    }

    drawVibrationArrows(ctx, offsetX, offsetY, pixelLattice, cols, rows) {
        ctx.strokeStyle = 'rgba(255, 204, 0, 0.7)';
        ctx.fillStyle = 'rgba(255, 204, 0, 0.9)';
        ctx.lineWidth = 1.5;

        const arrowSpacing = 3;
        const arrowSize = Math.min(12, pixelLattice / 4);

        for (let i = 0; i < cols; i += arrowSpacing) {
            for (let j = 0; j < rows; j += arrowSpacing) {
                const cx = offsetX + i * pixelLattice;
                const cy = offsetY + j * pixelLattice;

                const phase = this.state.time * this.params.animSpeed * 0.05;
                const dx = Math.sin(phase + i * 0.5) * arrowSize;
                const dy = Math.cos(phase + j * 0.5) * arrowSize;

                ctx.beginPath();
                ctx.moveTo(cx, cy);
                ctx.lineTo(cx + dx, cy + dy);
                ctx.stroke();

                const angle = Math.atan2(dy, dx);
                ctx.beginPath();
                ctx.moveTo(cx + dx, cy + dy);
                ctx.lineTo(cx + dx - arrowSize * 0.4 * Math.cos(angle - 0.5),
                           cy + dy - arrowSize * 0.4 * Math.sin(angle - 0.5));
                ctx.lineTo(cx + dx - arrowSize * 0.4 * Math.cos(angle + 0.5),
                           cy + dy - arrowSize * 0.4 * Math.sin(angle + 0.5));
                ctx.closePath();
                ctx.fill();
            }
        }
    }

    initWaveField() {
        this.waveField = [];
        for (let i = 0; i < this.gridSize; i++) {
            this.waveField[i] = [];
            for (let j = 0; j < this.gridSize; j++) {
                this.waveField[i][j] = 0;
            }
        }
    }

    updateWaveField() {
        const dt = 0.02 * this.params.animSpeed;
        const c = 1;
        const dx = 1;
        const newField = [];

        for (let i = 0; i < this.gridSize; i++) {
            newField[i] = [];
            for (let j = 0; j < this.gridSize; j++) {
                if (i === 0 || i === this.gridSize - 1 || j === 0 || j === this.gridSize - 1) {
                    newField[i][j] = 0;
                } else {
                    const lap = (this.waveField[i + 1][j] + this.waveField[i - 1][j] +
                                this.waveField[i][j + 1] + this.waveField[i][j - 1] -
                                4 * this.waveField[i][j]) / (dx * dx);
                    newField[i][j] = this.waveField[i][j] + c * c * dt * dt * lap;
                }
            }
        }

        const sourceX = Math.floor(this.gridSize / 2);
        const sourceY = Math.floor(this.gridSize / 2);
        const omega = 2 * Math.PI * this.params.waveFrequency * 0.001;
        newField[sourceX][sourceY] = Math.sin(this.state.time * omega * 0.05) * this.params.waveAmplitude;

        const oldField = this.waveField;
        this.waveField = [];
        for (let i = 0; i < this.gridSize; i++) {
            this.waveField[i] = [];
            for (let j = 0; j < this.gridSize; j++) {
                this.waveField[i][j] = newField[i][j] - oldField[i][j] + this.waveField[i][j] * 0.99;
            }
        }

        this.state.time++;
    }

    animate() {
        if (!this.state.isAnimating) return;
        this.updateWaveField();
        this.drawStructure();
        this.state.animationFrame = requestAnimationFrame(() => this.animate());
    }

    startAnimation() {
        if (this.state.isAnimating) return;
        this.state.isAnimating = true;
        this.initWaveField();
        this.state.time = 0;
        this.animate();
    }

    stopAnimation() {
        this.state.isAnimating = false;
        if (this.state.animationFrame) {
            cancelAnimationFrame(this.state.animationFrame);
        }
        this.drawStructure();
    }

    computeBandGap() {
        const a = this.params.latticeConstant;
        const rhoS = this.params.scattererDensity;
        const rhoM = this.params.matrixDensity;
        const f = this.params.fillFactor;

        const cL_S = 5900;
        const cT_S = 3200;
        const cL_M = 2500;
        const cT_M = 1200;

        const rhoAvg = f * rhoS + (1 - f) * rhoM;
        const cLAvg = (f * rhoS * cL_S + (1 - f) * rhoM * cL_M) / rhoAvg;
        const cTAvg = (f * rhoS * cT_S + (1 - f) * rhoM * cT_M) / rhoAvg;

        const Z_S = rhoS * cT_S;
        const Z_M = rhoM * cT_M;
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

            const tMatrix = this.computeTMatrix(kR, impedanceRatio, densityRatio, velocityRatio, f);
            const latticeSum = this.computeLatticeSum(k0, R, a, G);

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
            const dos = this.computeDOS(freq, braggFreqs, braggBaseStrength, tMatrix, f);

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

        this.state.bandGaps = bandGaps;
        this.state.spectrum = spectrum;

        this.displayResults(bandGaps, cLAvg, cTAvg, braggFreqs, lrFreq, braggBaseStrength, tMatrixAvg, f, R);
        this.drawSpectrum(spectrum, bandGaps);
    }

    computeTMatrix(kR, impedanceRatio, densityRatio, velocityRatio, f) {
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
        s1 = Math.min(0.8, s1 * fMod * 0.8 * (1 + 1.5 * kR));
        return { s0, s1, multipoleOrder: m };
    }

    computeLatticeSum(k0, R, a, G) {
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

    computeDOS(freq, braggFreqs, braggStrength, tMatrix, f) {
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

    displayResults(bandGaps, cL, cT, braggFreqs, localResFreq, braggStrength, tMatrixAvg, f, R) {
        const display = document.getElementById('resultsDisplay');
        let html = '';

        const scatteringEff = f * (1 - f) * 4;

        if (bandGaps.length === 0) {
            html += '<div class="result-item">未检测到完整带隙</div>';
        } else {
            html += `<div class="result-item">检测到 <span class="gap-value">${bandGaps.length}</span> 个带隙：</div>`;
            bandGaps.forEach((gap, i) => {
                const type = gap.center < braggFreqs[0] * 0.8 ? '局域共振' : 'Bragg散射';
                html += `<div class="result-item">
                    带隙 ${i + 1} [${type}]: <span class="freq-value">${(gap.start / 1000).toFixed(1)}</span> - 
                    <span class="freq-value">${(gap.end / 1000).toFixed(1)}</span> kHz
                    (宽: <span class="gap-value">${(gap.width / 1000).toFixed(1)}</span> kHz,
                    衰: <span class="gap-value">${gap.maxAttenuation.toFixed(1)}</span> dB,
                    DoS: <span class="gap-value">${gap.minDos.toFixed(3)}</span>)
                </div>`;
            });
        }

        html += `<div class="result-item">c_L: <span class="gap-value">${cL.toFixed(0)}</span> m/s</div>`;
        html += `<div class="result-item">c_T: <span class="gap-value">${cT.toFixed(0)}</span> m/s</div>`;
        html += `<div class="result-item">f_B1: <span class="freq-value">${(braggFreqs[0] / 1000).toFixed(1)}</span> kHz</div>`;
        html += `<div class="result-item">f_B2: <span class="freq-value">${(braggFreqs[1] / 1000).toFixed(1)}</span> kHz</div>`;
        html += `<div class="result-item">f_LR: <span class="freq-value">${(localResFreq / 1000).toFixed(1)}</span> kHz</div>`;
        html += `<div class="result-item">散射效率: <span class="gap-value">${scatteringEff.toFixed(2)}</span></div>`;
        html += `<div class="result-item">T-矩阵: s₀=<span class="gap-value">${tMatrixAvg.s0.toFixed(4)}</span> s₁=<span class="gap-value">${tMatrixAvg.s1.toFixed(4)}</span></div>`;
        html += `<div class="result-item">散射体半径: <span class="gap-value">${(R * 1000).toFixed(2)}</span> mm</div>`;

        display.innerHTML = html;
    }

    drawSpectrum(spectrum, bandGaps) {
        const ctx = this.spectrumCtx;
        const W = this.spectrumCanvas.width;
        const H = this.spectrumCanvas.height;

        ctx.fillStyle = '#0a0a1a';
        ctx.fillRect(0, 0, W, H);

        const padding = { left: 60, right: 20, top: 30, bottom: 50 };
        const plotW = W - padding.left - padding.right;
        const plotH = H - padding.top - padding.bottom;

        if (bandGaps && bandGaps.length > 0) {
            const maxFreq = spectrum[spectrum.length - 1].frequency;
            bandGaps.forEach(gap => {
                const x1 = padding.left + (gap.start / maxFreq) * plotW;
                const x2 = padding.left + (gap.end / maxFreq) * plotW;
                ctx.fillStyle = 'rgba(255, 100, 100, 0.15)';
                ctx.fillRect(x1, padding.top, x2 - x1, plotH);

                ctx.strokeStyle = 'rgba(255, 50, 50, 0.9)';
                ctx.lineWidth = 2;
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.moveTo(x1, padding.top);
                ctx.lineTo(x1, padding.top + plotH);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(x2, padding.top);
                ctx.lineTo(x2, padding.top + plotH);
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.fillStyle = 'rgba(255, 100, 100, 0.9)';
                ctx.font = 'bold 9px sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(`${(gap.start / 1000).toFixed(1)}`, x1, padding.top + plotH + 34);
                ctx.fillText(`${(gap.end / 1000).toFixed(1)}`, x2, padding.top + plotH + 34);
            });
        }

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 1;
        ctx.strokeRect(padding.left, padding.top, plotW, plotH);

        ctx.fillStyle = '#888';
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'right';
        for (let i = 0; i <= 5; i++) {
            const y = padding.top + plotH - (i / 5) * plotH;
            const val = (i / 5).toFixed(1);
            ctx.fillText(val, padding.left - 8, y + 4);
            ctx.beginPath();
            ctx.moveTo(padding.left, y);
            ctx.lineTo(padding.left - 5, y);
            ctx.stroke();
        }

        const maxFreq = spectrum[spectrum.length - 1].frequency;
        ctx.textAlign = 'center';
        for (let i = 0; i <= 5; i++) {
            const x = padding.left + (i / 5) * plotW;
            const val = ((i / 5) * maxFreq / 1000).toFixed(1);
            ctx.fillText(val, x, padding.top + plotH + 20);
            ctx.beginPath();
            ctx.moveTo(x, padding.top + plotH);
            ctx.lineTo(x, padding.top + plotH + 5);
            ctx.stroke();
        }

        ctx.fillStyle = '#aaa';
        ctx.font = '12px sans-serif';
        ctx.fillText('频率 (kHz)', padding.left + plotW / 2, H - 10);

        ctx.save();
        ctx.translate(15, padding.top + plotH / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('传输系数', 0, 0);
        ctx.restore();

        ctx.beginPath();
        ctx.strokeStyle = '#00d4ff';
        ctx.lineWidth = 2;
        for (let i = 0; i < spectrum.length; i++) {
            const x = padding.left + (spectrum[i].frequency / maxFreq) * plotW;
            const y = padding.top + plotH - spectrum[i].transmission * plotH;
            if (i === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        }
        ctx.stroke();

        const gradient = ctx.createLinearGradient(0, padding.top, 0, padding.top + plotH);
        gradient.addColorStop(0, 'rgba(0, 212, 255, 0.3)');
        gradient.addColorStop(1, 'rgba(0, 212, 255, 0)');
        ctx.lineTo(padding.left + plotW, padding.top + plotH);
        ctx.lineTo(padding.left, padding.top + plotH);
        ctx.closePath();
        ctx.fillStyle = gradient;
        ctx.fill();

        const currentFreq = this.params.waveFrequency;
        if (currentFreq <= maxFreq) {
            const x = padding.left + (currentFreq / maxFreq) * plotW;
            ctx.beginPath();
            ctx.moveTo(x, padding.top);
            ctx.lineTo(x, padding.top + plotH);
            ctx.strokeStyle = '#ffcc00';
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 5]);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#ffcc00';
            ctx.font = 'bold 11px sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(`${(currentFreq / 1000).toFixed(1)} kHz`, x + 5, padding.top + 15);
        }

        if (bandGaps && bandGaps.length > 0) {
            ctx.fillStyle = 'rgba(255, 100, 100, 0.8)';
            ctx.font = 'bold 10px sans-serif';
            ctx.textAlign = 'center';
            bandGaps.forEach((gap, i) => {
                const x = padding.left + ((gap.start + gap.end) / 2 / maxFreq) * plotW;
                ctx.fillText(`带隙${i + 1}`, x, padding.top + 15);
            });
        }
    }

    drawEmptySpectrum() {
        const ctx = this.spectrumCtx;
        const W = this.spectrumCanvas.width;
        const H = this.spectrumCanvas.height;

        ctx.fillStyle = '#0a0a1a';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#666';
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('点击"计算带隙"生成传输谱', W / 2, H / 2);
    }

    drawCompareSpectrum(compareData) {
        const ctx = this.compareCtx;
        const W = this.compareCanvas.width;
        const H = this.compareCanvas.height;

        ctx.fillStyle = '#0a0a1a';
        ctx.fillRect(0, 0, W, H);

        const padding = { left: 60, right: 20, top: 30, bottom: 50 };
        const plotW = W - padding.left - padding.right;
        const plotH = H - padding.top - padding.bottom;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 1;
        ctx.strokeRect(padding.left, padding.top, plotW, plotH);

        ctx.fillStyle = '#888';
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'right';
        for (let i = 0; i <= 5; i++) {
            const y = padding.top + plotH - (i / 5) * plotH;
            ctx.fillText((i / 5).toFixed(1), padding.left - 8, y + 4);
        }

        const allMaxFreq = Math.max(...compareData.map(d => d.spectrum[d.spectrum.length - 1].frequency));
        ctx.textAlign = 'center';
        for (let i = 0; i <= 5; i++) {
            const x = padding.left + (i / 5) * plotW;
            ctx.fillText(((i / 5) * allMaxFreq / 1000).toFixed(1), x, padding.top + plotH + 20);
        }

        ctx.fillStyle = '#aaa';
        ctx.font = '12px sans-serif';
        ctx.fillText('频率 (kHz)', padding.left + plotW / 2, H - 10);

        ctx.save();
        ctx.translate(15, padding.top + plotH / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('传输系数', 0, 0);
        ctx.restore();

        compareData.forEach((data, idx) => {
            const color = this.compareColors[idx % this.compareColors.length];
            ctx.beginPath();
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            for (let i = 0; i < data.spectrum.length; i++) {
                const x = padding.left + (data.spectrum[i].frequency / allMaxFreq) * plotW;
                const y = padding.top + plotH - data.spectrum[i].transmission * plotH;
                if (i === 0) {
                    ctx.moveTo(x, y);
                } else {
                    ctx.lineTo(x, y);
                }
            }
            ctx.stroke();
        });

        const legendHtml = compareData.map((d, i) =>
            `<span class="legend-line" style="--c:${this.compareColors[i % this.compareColors.length]}">${d.name || `结构 ${i + 1}`}</span>`
        ).join('');
        document.getElementById('compareLegend').innerHTML = legendHtml;

        compareData.forEach((d, i) => {
            const style = document.createElement('style');
            style.textContent = `.legend-line:nth-child(${i + 1})::before { background: ${this.compareColors[i % this.compareColors.length]}; }`;
            document.head.appendChild(style);
        });
    }

    async saveCurrentStructure() {
        if (!this.state.spectrum) {
            alert('请先点击"计算带隙"生成传输谱');
            return;
        }

        const name = document.getElementById('structureName').value.trim() || `结构 ${new Date().toLocaleString()}`;
        const avgBandgapWidth = this.state.bandGaps && this.state.bandGaps.length > 0
            ? this.state.bandGaps.reduce((s, g) => s + g.width, 0) / this.state.bandGaps.length
            : null;
        const maxAttenuation = this.state.bandGaps && this.state.bandGaps.length > 0
            ? Math.max(...this.state.bandGaps.map(g => g.maxAttenuation))
            : null;
        const dosMin = this.state.bandGaps && this.state.bandGaps.length > 0
            ? Math.min(...this.state.bandGaps.map(g => g.minDos))
            : null;

        try {
            let response, data;

            if (this.state.currentStructureId) {
                response = await fetch(`/api/structures/${this.state.currentStructureId}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        name,
                        lattice_constant: this.params.latticeConstant,
                        scatterer_density: this.params.scattererDensity,
                        matrix_density: this.params.matrixDensity,
                        fill_factor: this.params.fillFactor,
                        avg_bandgap_width: avgBandgapWidth,
                        max_attenuation: maxAttenuation,
                        dos_min: dosMin
                    })
                });
                data = await response.json();
                if (!data.success) throw new Error('更新失败');
            } else {
                response = await fetch('/api/structures', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        name,
                        lattice_constant: this.params.latticeConstant,
                        scatterer_density: this.params.scattererDensity,
                        matrix_density: this.params.matrixDensity,
                        fill_factor: this.params.fillFactor,
                        avg_bandgap_width: avgBandgapWidth,
                        max_attenuation: maxAttenuation,
                        dos_min: dosMin
                    })
                });
                data = await response.json();
                this.state.currentStructureId = data.id;
            }

            await this.saveSnapshot();
            alert('结构保存成功！');
            this.refreshLibrary();
        } catch (err) {
            alert('保存失败: ' + err.message);
        }
    }

    async saveSnapshot() {
        if (!this.state.spectrum) return;
        if (!this.state.currentStructureId) return;

        try {
            await fetch(`/api/snapshots/${this.state.currentStructureId}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    snapshots: this.state.spectrum,
                    band_gap_data: this.state.bandGaps,
                    bandgaps: this.state.bandGaps
                })
            });
        } catch (err) {
            console.error('快照保存失败:', err);
        }
    }

    async refreshLibrary() {
        try {
            const response = await fetch('/api/structures');
            const structures = await response.json();
            this.state.libraryStructures = structures;

            const list = document.getElementById('structureList');
            if (structures.length === 0) {
                list.innerHTML = '<p style="color:#888;">暂无已保存结构</p>';
                return;
            }

            list.innerHTML = structures.map(s => `
                <div class="structure-item" data-id="${s.id}" ${this.state.currentStructureId === s.id ? 'selected' : ''}>
                    <div class="item-name">${s.name || `结构 #${s.id}`}</div>
                    <div class="item-params">
                        a=${s.lattice_constant.toFixed(3)}m | ρₛ=${s.scatterer_density.toFixed(0)} | f=${s.fill_factor.toFixed(2)}
                    </div>
                    <div class="item-meta">
                        ${s.avg_bandgap_width ? `带隙宽: ${(s.avg_bandgap_width / 1000).toFixed(1)} kHz | ` : ''}
                        ${s.created_at}
                    </div>
                </div>
            `).join('');

            list.querySelectorAll('.structure-item').forEach(item => {
                item.addEventListener('click', () => {
                    item.classList.toggle('selected');
                    this.updateDeleteButton();
                    if (item.classList.contains('selected')) {
                        this.loadStructure(parseInt(item.dataset.id));
                    }
                });
            });
        } catch (err) {
            console.error('加载结构库失败:', err);
            document.getElementById('structureList').innerHTML = '<p style="color:#e74c3c;">加载失败</p>';
        }
    }

    async loadStructure(id) {
        try {
            const [structRes, snapRes] = await Promise.all([
                fetch(`/api/structures/${id}`),
                fetch(`/api/snapshots/${id}`)
            ]);

            const structure = await structRes.json();
            const snapshots = await snapRes.json();

            this.params.latticeConstant = structure.lattice_constant;
            this.params.scattererDensity = structure.scatterer_density;
            this.params.matrixDensity = structure.matrix_density;
            this.params.fillFactor = structure.fill_factor;
            this.state.currentStructureId = id;
            this.state.currentStructureName = structure.name || '';

            document.getElementById('latticeConstant').value = structure.lattice_constant;
            document.getElementById('scattererDensity').value = structure.scatterer_density;
            document.getElementById('matrixDensity').value = structure.matrix_density;
            document.getElementById('fillFactor').value = structure.fill_factor;
            document.getElementById('structureName').value = structure.name || '';
            this.updateParamDisplays();

            if (snapshots.length > 0) {
                this.state.spectrum = snapshots.map(s => ({
                    frequency: s.frequency,
                    transmission: s.transmission,
                    attenuation: s.attenuation,
                    dos: s.dos || 1.0
                }));

                if (snapshots[0].band_gap_data) {
                    this.state.bandGaps = snapshots[0].band_gap_data;
                } else {
                    this.computeBandGap();
                    return;
                }

                this.drawSpectrum(this.state.spectrum, this.state.bandGaps);
                this.displayResultsFromSnap(snapshots[0].band_gap_data || []);
            }

            this.drawStructure();
            this.initWaveField();
        } catch (err) {
            console.error('加载结构失败:', err);
        }
    }

    displayResultsFromSnap(bandGaps) {
        const display = document.getElementById('resultsDisplay');
        if (!bandGaps || bandGaps.length === 0) {
            display.innerHTML = '<div class="result-item">未检测到带隙数据</div>';
            return;
        }

        let html = `<div class="result-item">已加载 <span class="gap-value">${bandGaps.length}</span> 个带隙：</div>`;
        bandGaps.forEach((gap, i) => {
            html += `<div class="result-item">
                带隙 ${i + 1}: <span class="freq-value">${(gap.start / 1000).toFixed(1)}</span> - 
                <span class="freq-value">${(gap.end / 1000).toFixed(1)}</span> kHz
                (宽: <span class="gap-value">${(gap.width / 1000).toFixed(1)}</span> kHz,
                衰: <span class="gap-value">${(gap.maxAttenuation || 0).toFixed(1)}</span> dB)
            </div>`;
        });
        display.innerHTML = html;
    }

    updateDeleteButton() {
        const selected = document.querySelectorAll('.structure-item.selected');
        document.getElementById('btnDeleteSelected').disabled = selected.length === 0;
    }

    async deleteSelectedStructures() {
        const selected = document.querySelectorAll('.structure-item.selected');
        if (selected.length === 0) return;
        if (!confirm(`确定要删除选中的 ${selected.length} 个结构吗？`)) return;

        try {
            for (const item of selected) {
                const id = parseInt(item.dataset.id);
                await fetch(`/api/structures/${id}`, { method: 'DELETE' });
                if (this.state.currentStructureId === id) {
                    this.state.currentStructureId = null;
                }
            }
            this.refreshLibrary();
        } catch (err) {
            alert('删除失败: ' + err.message);
        }
    }

    async runOptimization() {
        const freqLow = (this.params.optFreqLow || 100) * 1000;
        const freqHigh = (this.params.optFreqHigh || 300) * 1000;
        const maxIter = this.params.optIter || 50;

        document.getElementById('optimizeResults').innerHTML = '<p style="color:#888;">正在优化...</p>';

        try {
            const response = await fetch(
                `/api/optimize?freq_low=${freqLow}&freq_high=${freqHigh}&max_iter=${maxIter}`
            );
            const data = await response.json();

            if (!data.best || !data.recommendations) {
                throw new Error('优化结果无效');
            }

            let html = `<div class="opt-best">
                <h4>🏆 最优推荐</h4>
                <div>a: <span class="gap-value">${data.best.a.toFixed(4)}m</span></div>
                <div>ρₛ: <span class="gap-value">${data.best.rhoS.toFixed(0)}kg/m³</span></div>
                <div>ρₘ: <span class="gap-value">${data.best.rhoM.toFixed(0)}kg/m³</span></div>
                <div>f: <span class="gap-value">${data.best.f.toFixed(2)}</span></div>
                <div>目标频段带隙: <span class="freq-value">${(data.best.overlap_in_target_hz / 1000).toFixed(1)} kHz</span></div>
                <div>最大衰减: <span class="gap-value">${data.best.max_attenuation_db.toFixed(1)} dB</span></div>
                <button class="btn btn-small btn-primary" id="btnApplyBest" style="margin-top:10px;">应用参数</button>
            </div>`;

            html += `<div style="margin:10px 0; color:#888;">其他推荐 (点击应用):</div>`;
            data.recommendations.forEach((r, i) => {
                html += `<div class="opt-item" data-idx="${i}">
                    <span class="opt-score">#${i + 1}</span>
                    a=${r.a.toFixed(4)}m f=${r.f.toFixed(2)}
                    | 带隙: ${(r.overlap_in_target_hz / 1000).toFixed(1)}kHz
                    | 衰: ${r.max_attenuation_db.toFixed(1)}dB
                </div>`;
            });

            document.getElementById('optimizeResults').innerHTML = html;

            document.getElementById('btnApplyBest').addEventListener('click', () => {
                this.applyOptParams(data.best);
            });

            document.querySelectorAll('.opt-item').forEach(item => {
                item.addEventListener('click', () => {
                    const idx = parseInt(item.dataset.idx);
                    this.applyOptParams(data.recommendations[idx]);
                });
            });

            this.state.lastOptimization = data;
        } catch (err) {
            document.getElementById('optimizeResults').innerHTML = `<p style="color:#e74c3c;">优化失败: ${err.message}</p>`;
        }
    }

    applyOptParams(params) {
        this.params.latticeConstant = params.a;
        this.params.scattererDensity = params.rhoS;
        this.params.matrixDensity = params.rhoM;
        this.params.fillFactor = params.f;

        document.getElementById('latticeConstant').value = params.a;
        document.getElementById('scattererDensity').value = params.rhoS;
        document.getElementById('matrixDensity').value = params.rhoM;
        document.getElementById('fillFactor').value = params.f;
        this.updateParamDisplays();

        this.drawStructure();
        this.initWaveField();
        this.computeBandGap();

        document.querySelectorAll('.tab-btn')[0].click();
    }

    async refreshCompareList() {
        try {
            const response = await fetch('/api/structures');
            const structures = await response.json();

            const list = document.getElementById('compareList');
            if (structures.length === 0) {
                list.innerHTML = '<p style="color:#888;">暂无已保存结构</p>';
                return;
            }

            list.innerHTML = structures.map(s => `
                <div class="compare-item" data-id="${s.id}">
                    <div class="item-name">${s.name || `结构 #${s.id}`}</div>
                    <div class="item-params">
                        a=${s.lattice_constant.toFixed(3)}m | f=${s.fill_factor.toFixed(2)}
                        ${s.avg_bandgap_width ? `| 带隙: ${(s.avg_bandgap_width / 1000).toFixed(1)}kHz` : ''}
                    </div>
                </div>
            `).join('');

            list.querySelectorAll('.compare-item').forEach(item => {
                item.addEventListener('click', () => {
                    this.toggleCompareSelection(parseInt(item.dataset.id), item);
                });
            });
        } catch (err) {
            console.error('加载对比列表失败:', err);
        }
    }

    toggleCompareSelection(id, element) {
        const idx = this.state.selectedStructures.indexOf(id);
        if (idx > -1) {
            this.state.selectedStructures.splice(idx, 1);
            element.classList.remove('selected');
        } else {
            if (this.state.selectedStructures.length >= 6) {
                alert('最多选择6个结构进行对比');
                return;
            }
            this.state.selectedStructures.push(id);
            element.classList.add('selected');
        }
        this.updateCompareSelected();
    }

    updateCompareSelected() {
        const container = document.getElementById('compareSelected');
        if (this.state.selectedStructures.length === 0) {
            container.innerHTML = '<p style="color:#888;font-size:12px;">点击上方结构添加到对比</p>';
            return;
        }

        container.innerHTML = this.state.selectedStructures.map(id => {
            const s = this.state.libraryStructures.find(x => x.id === id);
            const name = s ? (s.name || `结构 #${id}`) : `结构 #${id}`;
            return `<span class="selected-tag">${name}<span class="remove-btn" data-id="${id}">×</span></span>`;
        }).join('');

        container.querySelectorAll('.remove-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.id);
                const item = document.querySelector(`.compare-item[data-id="${id}"]`);
                if (item) item.classList.remove('selected');
                const idx = this.state.selectedStructures.indexOf(id);
                if (idx > -1) this.state.selectedStructures.splice(idx, 1);
                this.updateCompareSelected();
            });
        });
    }

    clearCompare() {
        this.state.selectedStructures = [];
        document.querySelectorAll('.compare-item').forEach(i => i.classList.remove('selected'));
        this.updateCompareSelected();
        document.getElementById('compareContainer').style.display = 'none';
    }

    async showComparison() {
        if (this.state.selectedStructures.length < 2) {
            alert('请至少选择2个结构进行对比');
            return;
        }

        const compareData = [];
        for (const id of this.state.selectedStructures) {
            try {
                const [structRes, snapRes] = await Promise.all([
                    fetch(`/api/structures/${id}`),
                    fetch(`/api/snapshots/${id}`)
                ]);
                const structure = await structRes.json();
                const snapshots = await snapRes.json();

                if (snapshots.length > 0) {
                    compareData.push({
                        id,
                        name: structure.name || `结构 #${id}`,
                        spectrum: snapshots.map(s => ({
                            frequency: s.frequency,
                            transmission: s.transmission
                        })),
                        structure
                    });
                }
            } catch (err) {
                console.error(`加载结构 ${id} 失败:`, err);
            }
        }

        if (compareData.length < 2) {
            alert('选中的结构缺少传输谱数据');
            return;
        }

        this.state.compareData = compareData;
        document.getElementById('compareContainer').style.display = 'block';
        this.drawCompareSpectrum(compareData);
        document.getElementById('compareMode').style.display = 'inline';
    }
}

const simulator = new PhononicSimulator();