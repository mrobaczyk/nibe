import test from 'node:test';
import assert from 'node:assert/strict';

// ChartManager dotyka globali przeglądarki (Chart, document) w konstruktorze
// i w draw(), więc podstawiamy minimalne atrapy przed importem modułu.
class FakeChart {
    constructor(canvas, config) {
        FakeChart.instances.push(this);
        this.canvas = canvas;
        this.type = config.type;
        this.config = config;
        this.data = config.data;
        this.options = config.options;
        this.updateModes = [];
        this.destroyed = false;
    }
    update(mode) { this.updateModes.push(mode ?? 'default'); }
    destroy() { this.destroyed = true; }
    resize() { }
}

FakeChart.instances = [];

globalThis.Chart = Object.assign(FakeChart, {
    registry: { plugins: { get: () => ({ id: 'verticalLine' }) } }
});
globalThis.document = { getElementById: (id) => ({ id }) };

const { ChartManager } = await import('../../web/charts.js');
const { CONFIG } = await import('../../web/config.js');

function drawArgs(overrides = {}) {
    return {
        datasets: [{ l: 'A', k: 'v', c: '#111111' }],
        rawData: [{ ts: '2026-01-01 00:00', tsMs: Date.UTC(2026, 0, 1), v: 1 }],
        ...overrides
    };
}

test('draw tworzy wykres przy pierwszym wywołaniu', () => {
    FakeChart.instances.length = 0;
    const mgr = new ChartManager();
    const { datasets, rawData } = drawArgs();

    mgr.draw('c-x', 'Tytuł', datasets, { rawData });

    assert.equal(FakeChart.instances.length, 1);
    assert.equal(mgr.charts['c-x'].destroyed, false);
});

test('draw aktualizuje istniejący wykres zamiast niszczyć i tworzyć od nowa', () => {
    FakeChart.instances.length = 0;
    const mgr = new ChartManager();
    const { datasets, rawData } = drawArgs();

    mgr.draw('c-x', 'Pierwszy', datasets, { rawData });
    const first = mgr.charts['c-x'];

    mgr.draw('c-x', 'Drugi', datasets, { rawData, min: 123, max: 456 });

    assert.equal(FakeChart.instances.length, 1, 'instancja wykresu nie jest odtwarzana');
    assert.equal(first.destroyed, false, 'stary wykres nie jest niszczony');
    assert.equal(mgr.charts['c-x'], first, 'to nadal ta sama instancja');
    assert.deepEqual(first.updateModes, ['none'], 'aktualizacja bez animacji');
    assert.equal(first.data.datasets[0].label, 'A', 'nowe datasety podmienione');
    assert.equal(first.options.plugins.title.text, 'DRUGI', 'opcje (np. tytuł) podmieniane');
    assert.equal(first.options.scales.x.min, 123, 'zakres osi podmieniany');
});

test('draw niszczy i odtwarza wykres przy zmianie typu', () => {
    FakeChart.instances.length = 0;
    const mgr = new ChartManager();
    const { datasets, rawData } = drawArgs();

    mgr.draw('c-x', 'Linia', datasets, { rawData });
    const first = mgr.charts['c-x'];

    mgr.draw('c-x', 'Słupek', datasets, { rawData, type: 'bar' });

    assert.equal(first.destroyed, true, 'stara instancja zniszczona przy zmianie typu');
    assert.equal(FakeChart.instances.length, 2);
    assert.notEqual(mgr.charts['c-x'], first);
    assert.equal(mgr.charts['c-x'].type, 'bar');
});

test('draw wyłącza i przywraca etykiety słupków podczas aktualizacji wykresu', () => {
    const mgr = new ChartManager();
    const { datasets, rawData } = drawArgs();
    const ctx = { dataset: { data: [{ y: 2 }] }, dataIndex: 0, chart: { config: { type: 'bar' } } };

    mgr.draw('c-x', 'Słupek', datasets, { rawData, type: 'bar', showDataLabels: false });
    const chart = mgr.charts['c-x'];
    assert.equal(chart.options.plugins.datalabels.display, false);

    mgr.draw('c-x', 'Słupek', datasets, { rawData, type: 'bar', showDataLabels: true });
    assert.equal(mgr.charts['c-x'], chart);
    assert.equal(chart.options.plugins.datalabels.display(ctx), true);
});

test('draw ukrywa legendę startów i zachowuje jej stan po włączeniu', () => {
    const mgr = new ChartManager();
    const config = CONFIG.CHART_CONFIG.find(chart => chart.id === 'c-daily-starts');
    const { rawData } = drawArgs();
    const options = { ...config, rawData, type: 'bar' };
    mgr.draw(config.id, 'Starty', config.datasets, options);
    const chart = mgr.charts[config.id];
    assert.equal(chart.options.plugins.legend.display, false);

    mgr.toggleLegend(config.id);
    mgr.draw(config.id, 'Starty', config.datasets, options);
    assert.equal(chart.options.plugins.legend.display, true);
});

test('draw pokazuje etykiety dla maksymalnie 30 pozycji wykresu słupkowego', () => {
    const mgr = new ChartManager();
    const datasets = [
        { l: 'A', k: 'v', c: '#111111', t: 'bar' },
        { l: 'B', k: 'v', c: '#222222', t: 'bar' }
    ];
    const rawData = Array.from({ length: 31 }, (_, i) => ({
        ts: '2026-01-01 00:00', tsMs: Date.UTC(2026, 0, 1, i), v: 1
    }));

    mgr.draw('c-x', 'Słupek', datasets, { rawData: rawData.slice(0, 30), type: 'bar' });
    const chart = mgr.charts['c-x'];
    assert.equal(typeof chart.options.plugins.datalabels.display, 'function');

    mgr.draw('c-x', 'Słupek', datasets, { rawData, type: 'bar' });
    assert.equal(chart.options.plugins.datalabels.display, false);

    mgr.draw('c-x', 'Słupek', datasets, { rawData: rawData.slice(0, 30), type: 'bar' });
    assert.equal(typeof chart.options.plugins.datalabels.display, 'function');
});
