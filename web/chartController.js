// chartController.js
// Owns chart visibility preferences, render jobs and the IntersectionObserver
// used to lazily render charts. Kept separate from App so chart lifecycle
// logic can be tested and reasoned about independently.
import { CONFIG } from './config.js';
import { TemplateManager } from './templateManager.js';

const CHART_PREFERENCES_KEY = 'nibe-chart-kpi-preferences';

export class ChartController {
    constructor(chartMgr, { getActiveFrame, onPreferenceChange } = {}) {
        this.chartMgr = chartMgr;
        this.getActiveFrame = getActiveFrame || (() => CONFIG.DEFAULTS.ACTIVE_FRAME);
        this.onPreferenceChange = onPreferenceChange || (() => { });

        this.chartPreferences = this.loadChartPreferences();
        this.chartRenderJobs = new Map();
        this.chartVisibility = new Map();
        this.appliedChartVisibility = new Map();
        this.chartObserver = null;
    }

    loadChartPreferences() {
        const chartedKpiIds = [...new Set(CONFIG.CHART_CONFIG.map(chart => chart.kpiId).filter(Boolean))];
        const defaults = Object.fromEntries(
            chartedKpiIds.map(kpiId => [kpiId, true])
        );

        try {
            const saved = JSON.parse(localStorage.getItem(CHART_PREFERENCES_KEY) || '{}');
            return Object.fromEntries(Object.keys(defaults).map(id => [
                id,
                typeof saved[id] === 'boolean' ? saved[id] : defaults[id]
            ]));
        } catch {
            return defaults;
        }
    }

    isChartEnabled(chartId) {
        const chart = CONFIG.CHART_CONFIG.find(item => item.id === chartId);
        return Boolean(chart && this.chartPreferences[chart.kpiId] && this.isChartAvailable(chartId));
    }

    isChartAvailable(chartId) {
        const isHistorical = chartId.startsWith('c-daily-');
        const frame = this.getActiveFrame();
        const longRange = frame === '90d' || /^([0-9]+)m$/.test(frame);
        return !longRange || isHistorical;
    }

    createChartsContainers() {
        TemplateManager.render('live-view', CONFIG.CHART_CONFIG, TemplateManager.chartCard);
    }

    setupChartObserver() {
        if (!('IntersectionObserver' in window)) {
            this.syncChartVisibility();
            return;
        }

        this.chartObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                const chartId = entry.target.id.slice(2);
                this.chartVisibility.set(chartId, entry.isIntersecting);

                if (entry.isIntersecting) {
                    this.renderChart(chartId);
                }
            });
        }, { rootMargin: '100px 0px' });

        this.syncChartVisibility();
    }

    setRenderJob(chartId, job) {
        this.chartRenderJobs.set(chartId, job);
        // Wykres zawiera stare dane, dopóki nie zostanie przerysowany (lazy rendering)
        document.getElementById(`p-${chartId}`)?.classList.add('is-stale');
    }

    renderChart(chartId) {
        const job = this.chartRenderJobs.get(chartId);
        if (!job) return;
        document.getElementById(`p-${chartId}`)?.classList.remove('is-stale');

        const rawData = typeof job.rawData === 'function' ? job.rawData() : job.rawData;
        this.chartMgr.draw(chartId, job.title, job.datasets, {
            ...job.options,
            rawData,
            showDataLabels: !['72h', '90d'].includes(this.getActiveFrame())
        });
    }

    renderEnabledVisibleCharts() {
        CONFIG.CHART_CONFIG.forEach(cfg => {
            if (this.isChartEnabled(cfg.id) && (!this.chartObserver || this.chartVisibility.get(cfg.id))) {
                this.renderChart(cfg.id);
            }
        });
    }

    resizeCharts() {
        Object.values(this.chartMgr.charts).forEach(chart => chart.resize());
    }

    // Debouncowany handler window.resize: przy przeciąganiu okna wykresy
    // przerysowują się raz po ustaniu zmian, a nie na każdy piksel.
    setupResizeListener() {
        if (this._resizeHandler) return;
        this._resizeHandler = () => {
            clearTimeout(this._resizeTimer);
            this._resizeTimer = setTimeout(() => this.resizeCharts(), CONFIG.NAVIGATION.RESIZE_DEBOUNCE_MS);
        };
        window.addEventListener('resize', this._resizeHandler);
    }

    teardownResizeListener() {
        if (!this._resizeHandler) return;
        clearTimeout(this._resizeTimer);
        window.removeEventListener('resize', this._resizeHandler);
        this._resizeHandler = null;
    }

    syncChartVisibility() {
        CONFIG.CHART_CONFIG.forEach(cfg => {
            const enabled = this.isChartEnabled(cfg.id);
            if (this.appliedChartVisibility.get(cfg.id) === enabled) return;

            this.appliedChartVisibility.set(cfg.id, enabled);
            const card = document.getElementById(`p-${cfg.id}`);
            if (!card) return;

            card.style.display = enabled ? '' : 'none';
            if (enabled) {
                if (this.chartObserver) {
                    this.chartVisibility.set(cfg.id, false);
                    this.chartObserver.observe(card);
                } else {
                    this.renderChart(cfg.id);
                }
                return;
            }

            this.chartObserver?.unobserve(card);
            this.chartVisibility.set(cfg.id, false);
            if (this.chartMgr.charts[cfg.id]) {
                this.chartMgr.charts[cfg.id].destroy();
                delete this.chartMgr.charts[cfg.id];
            }
        });
    }

    toggleKpiCharts(kpiId) {
        if (!(kpiId in this.chartPreferences)) return;
        const hasAvailableCharts = CONFIG.CHART_CONFIG.some(chart => chart.kpiId === kpiId && this.isChartAvailable(chart.id));
        if (!hasAvailableCharts) return;

        this.chartPreferences[kpiId] = !this.chartPreferences[kpiId];
        try {
            localStorage.setItem(CHART_PREFERENCES_KEY, JSON.stringify(this.chartPreferences));
        } catch (error) {
            console.warn('Nie udało się zapisać ustawień wykresów:', error);
        }

        this.onPreferenceChange();
        this.syncChartVisibility();
        if (!this.chartObserver) {
            CONFIG.CHART_CONFIG
                .filter(chart => chart.kpiId === kpiId && this.isChartEnabled(chart.id))
                .forEach(chart => this.renderChart(chart.id));
        }
    }

    toggleFullscreen(chartId) {
        const canvas = document.getElementById(chartId);
        if (!canvas) return;

        const card = canvas.closest('.card');
        const chartInstance = this.chartMgr.charts[chartId];

        const isFullscreen = card.classList.toggle('is-fullscreen');
        document.body.classList.toggle('chart-fullscreen-active', isFullscreen);

        if (isFullscreen) {
            window.scrollTo({ top: 0, behavior: 'instant' });
            this._escapeHandler = (event) => {
                if (event.key === 'Escape') this.toggleFullscreen(chartId);
            };
            document.addEventListener('keydown', this._escapeHandler);
        } else if (this._escapeHandler) {
            document.removeEventListener('keydown', this._escapeHandler);
            this._escapeHandler = null;
            // Po wyjściu (klawiszem lub przyciskiem) przeglądarka może trzymać
            // fokus na elemencie w karcie i pokazać outline. Zdejmujemy fokus,
            // ale tylko w obrębie zamykanej karty.
            const active = document.activeElement;
            if (active && typeof active.blur === 'function' && card.contains(active)) {
                active.blur();
            }
        }

        if (chartInstance) {
            chartInstance.resize();
            chartInstance.update('none');
        }
    }
}
