import { Utils } from './utils.js';
import { getDaysToPeriodicIncrease, isTemporaryLux } from './cwuMode.js';

const SYNC_DATE = new Date("2026-03-05T21:50:00"); // Data startu monitoringu prądu
const SYNC_LABEL = SYNC_DATE.toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });

export const CONFIG = {
    refreshIntervalMs: 300000, //5 minutes
    trendWindowMinutes: 20,
    get intervalMinutes() { return this.refreshIntervalMs / 60000; },
    startDate: new Date("2025-12-29T00:00:00Z"),
    cwuNames: { 0: "Oszczędny", 1: "Normalny", 2: "Luksusowy", 3: "Przegrzew" },
    syncTooltips: false,
    SETTINGS_API_URL: 'https://nibe-settings-gateway.michalrobaczyk.workers.dev',

    DATA: {
        RAW: 'data/data.json',
        STREAM: 'data/data_stream.json',
        CONFIG_HISTORY: 'data/config_history.json',
        HOURLY: 'data/hourly_stats.json',
        POWER_MODEL: 'data/power_model.json',
        ONLINE_THRESHOLD_MS: 15 * 60 * 1000, //15 minutes
        MS_PER_HOUR: 60 * 60 * 1000,
        MS_PER_DAY: 24 * 60 * 60 * 1000 //24 hours
    },

    NAVIGATION: {
        SHORT_RANGE_MAX_HRS: 24,
        SHORT_STEP_HRS: { small: 1, large: 24 },
        LONG_STEP_HRS: { small: 24, large: 168 },
        FUTURE_LOCK_MS: 60000,
        RESIZE_DEBOUNCE_MS: 200
    },

    OFFSETS: {
        cwu: 403.5,
        heating: 4817.1,
        starts: 1219,
        op_time_total: 1077.0,
        op_time_cwu: 67.0,
        date: SYNC_DATE,
        dateLabel: SYNC_LABEL
    },

    DEFAULTS: {
        ACTIVE_FRAME: '24h',
    },

    UI: {
        ALPHA_BAR: '80',
        ALPHA_ZONE: '33',
        BORDER_WIDTH: 2,
        POINT_RADIUS: 2,
        LINE_TENSION: 0.1
    },

    TIME_FRAMES: {
        '3h': { hrs: 3, unit: 'hour', agg: 'hourly' },
        '6h': { hrs: 6, unit: 'hour', agg: 'hourly' },
        '12h': { hrs: 12, unit: 'hour', agg: 'hourly' },
        '24h': { hrs: 24, unit: 'hour', agg: 'hourly' },
        '72h': { hrs: 72, unit: 'hour', agg: 'hourly' },
        '1d': { value: 1, unit: 'day', agg: 'daily' },
        '3d': { value: 3, unit: 'day', agg: 'daily' },
        '7d': { value: 7, unit: 'day', agg: 'daily' },
        '30d': { value: 30, unit: 'day', agg: 'daily' },
        '90d': { value: 90, unit: 'day', agg: 'daily' },
        '1m': { unit: 'month', agg: 'monthly' },
        '3m': { unit: 'month', agg: 'monthly' },
        '12m': { unit: 'month', agg: 'monthly' },
    },

    KPIS: [
        {
            id: 'status', t: 'Statusy',
            v: (s) => CONFIG.getStatusValue(s),
            u: (s) => CONFIG.getCycleMetrics(s),
            dynamicClass: (s) => CONFIG.getStatusClass(s)
        },
        {
            id: 'db_info', t: 'Status Bazy Danych', c: 'text-gray-400',
            v: (s) => f(s.totalCount, 0),
            u: (s) => {
                const health = s.calculated?.dbHealth;
                const healthClass = (health !== undefined && health < 95) ? 'text-red-400' : 'text-slate-500';
                return `Ostatnie ${f(s.calculated?.rangeLabel)}: <span class="text-emerald-500">+${f(s.dataCountRange, 0)}</span> 
                    <span class="${healthClass} font-mono">(${f(health, 0)}%)</span><br>
                    Dni od startu: ${f(s.calculated?.dbDaysFromStart, 0)}<br>Dni od synchro: ${f(s.calculated?.dbDaysFromSync, 0)}`;
            }
        },
        {
            id: 'starts', t: 'Starty', c: 'text-blue-400',
            v: (s) => `${f(s.calculated?.totalStarts, 0)} (${f(s.last?.starts, 0)})`,
            u: (s) => `Śr: ${f(s.calculated?.avgStarts)}/d<br>${f(s.calculated?.rangeLabel)}: +${f(s.calculated?.diffStarts, 0)}<br>${f(s.calculated?.ratio, 2)} h/start`
        },
        {
            id: 'op_time', t: 'Czas pracy (h)', c: 'text-emerald-400',
            v: (s) => `${f(s.calculated?.totalWorkHours, 0)} (${f(s.last?.op_time_total, 0)})`,
            u: (s) => `Śr: ${f(s.calculated?.avgWork)}/d<br>${f(s.calculated?.rangeLabel)}: +${f(s.calculated?.diffWork, 0)}<br>CWU: ${f(s.calculated?.totalCwuHours, 0)} (${f(s.calculated?.cwuPercentTime)}%)`
        },
        {
            id: 'power', t: 'Szac. Pobór Mocy', c: 'text-yellow-400',
            v: (s) => `${f(s.calculated?.currentPowerKw, 2)} kW`,
            u: (s) => ``
        },
        {
            id: 'consumption', t: 'Szac. zużycie (kWh)', c: 'text-orange-400',
            v: (s) => f(s.calculated?.totalConsKwh),
            u: (s) => `Śr: ${f(s.calculated?.avgConsKwh)}/d<br>${f(s.calculated?.rangeLabel)}: +${f(s.calculated?.diffConsKwh)}<br>CWU: ${f(s.calculated?.cwuConsKwh)} (${f(s.calculated?.cwuConsPercent)}%)`
        },
        {
            id: 'production', t: 'Produkcja (kWh)', c: 'text-yellow-400',
            v: (s) => {
                const sum = (s.last?.kwh_p_cwu ?? 0) + (s.last?.kwh_p_heat ?? 0);
                return `${f(s.calculated?.totalKwh)} (${f(sum)})`;
            },
            u: (s) => `Śr: ${f(s.calculated?.avgKwh)}/d<br>${f(s.calculated?.rangeLabel)}: +${f(s.calculated?.diffKwh)}<br>CWU: ${f(s.calculated?.cwuKwh)} (${f(s.calculated?.cwuPercentKwh)}%)`
        },
        {
            id: 'cop', t: `Szac. COP (od ${SYNC_LABEL})`, c: 'text-green-400',
            v: (s) => f(s.calculated?.totalCop, 2),
            u: (s) => `${f(s.calculated?.rangeLabel)}: ${f(s.calculated?.rangeCop, 2)}`
        },
        {
            id: 'curve', t: 'Krzywa / Przesunięcie', c: 'text-yellow-400',
            editableParameters: [
                { parameterId: '47007', field: 'heat_curve', label: 'Krzywa' },
                { parameterId: '47011', field: 'heat_offset', label: 'Przesunięcie' }
            ],
            v: (s) => `${f(s.last?.heat_curve, 0)} / ${f(s.last?.heat_offset, 0)}`,
            u: (s) => ''
        },
        {
            id: 'supply', t: 'Zasil. / Oblicz. (°C)', c: 'text-orange-400',
            v: (s) => `${f(s.last?.bt25_temp)} / ${f(s.last?.calc_flow)}`,
            u: (s) => {
                const val12 = s.last?.supply_line_eb101;
                const val3 = s.last?.return_line_eb101;
                const deltaVal = (val12 !== undefined && val3 !== undefined) ? (val12 - val3) : undefined;
                const isWorking = (s.last?.compressor_hz ?? 0) > 0;
                const colorClass = (isWorking && deltaVal < 2.0) ? 'text-rose-500 animate-pulse font-black' : 'text-slate-400';

                return `EB101 BT12: ${f(val12)}<br>EB101 BT3: ${f(val3)}<br>
                    Delta: <span class="${colorClass}">${f(deltaVal)}</span>`;
            }
        },
        {
            id: 'cwu_mode', t: 'Tryb CWU', c: 'text-pink-400',
            trendKey: 'cwu_load',
            v: (s) => {
                const mode = s.last?.cwu_mode_eff;
                return mode == null ? "--" : CONFIG.cwuNames[mode];
            },
            u: (s) => {
                const start = s.last?.cwu_start;
                const target = s.last?.cwu_target;
                const range = start != null && target != null ? `${f(start, 0)}-${f(target, 0)}°C` : '--';
                const days = getDaysToPeriodicIncrease(s.last?.tsMs);
                const nextLine = days == null ? '--' : days === 0 ? 'dziś' : days === 1 ? 'za 1 dzień' : `za ${days} dni`;
                return `BT7: ${f(s.last?.cwu_upper)}°C / BT6: ${f(s.last?.cwu_load)}°C<br>Temp. trybu: ${range}<br>Nast. przegrzew: ${nextLine}`;
            }
        },
        {
            id: 'pressure', t: 'Ciśnienie (bar)', c: 'text-green-400',
            v: (s) => `${f(s.last?.high_pressure)} / ${f(s.last?.low_pressure)}`,
            u: (s) => `Delta: ${f(s.last?.high_pressure - s.last?.low_pressure)}`
        },
        {
            id: 'temp_outdoor', t: 'Temp. Zewn.', c: 'text-blue-400',
            trendKey: 'outdoor',
            v: (s) => `${f(s.last?.outdoor)}°C`,
            u: (s) => `Średnia: ${f(s.last?.out_avg)}°C<br>Czas obliczania: ${f(s.last?.filter_time, 0)}h<br>Stop grzania: ${f(s.last?.stop_heating)}°C`
        },
        {
            id: 'dm', t: 'Stopniominuty', c: 'text-yellow-400',
            editableParameters: [
                { parameterId: '40941', field: 'dm', label: 'Stopniominuty' }
            ],
            trendKey: 'dm',
            v: (s) => f(s.last?.dm, 0),
            u: (s) => CONFIG.getDegreeMinutesStatus(s)
        },
        {
            id: 'compressor_hz', t: 'Sprężarka', c: 'text-emerald-400',
            trendKey: 'compressor_hz',
            v: (s) => `${f(s.last?.compressor_hz, 0)} Hz`,
            u: (s) => `Prędkość GP1: ${f(s.last?.pump_speed, 0)}%`
        }
    ],

    CHART_CONFIG: [
        {
            id: 'c-stats',
            kpiId: 'starts',
            title: () => 'LICZBA STARTÓW I TRYBY PRACY',
            datasets: [
                { l: 'Praca CO', c: 'rgba(59, 130, 246, 0.2)', t: 'bar', yAxisID: 'y-work', isZone: 'yCO' },
                { l: 'Ciepła Woda', c: 'rgba(236, 72, 153, 0.2)', t: 'bar', yAxisID: 'y-work', isZone: 'yCWU' },
                { l: 'Defrost', c: 'rgba(251, 191, 36, 0.6)', t: 'bar', yAxisID: 'y-work', isZone: 'yDefrost' },
                { l: 'Restart technologiczny', c: 'rgba(20, 184, 166, 0.6)', t: 'bar', yAxisID: 'y-work', isZone: 'yOilReturn' },
                { k: 'starts', l: 'Starty', c: '#fbbf24', s: true, h: false, p: 0 },
                { k: 'op_time_total', l: 'Czas pracy (h)', c: '#10b981', s: true, h: true, p: 0 }
            ]
        },
        {
            id: 'c-energy',
            kpiId: 'production',
            title: () => 'ENERGIA WYPRODUKOWANA (kWh)',
            datasets: [
                {
                    l: 'Łącznie',
                    d: (m) => m('kwh_p_heat') + m('kwh_p_cwu'),
                    c: '#3b82f6', s: false, h: false, p: 1
                },
                { k: 'kwh_p_heat', l: 'Ogrzewanie', c: '#eab308', s: false, h: true, p: 1 },
                { k: 'kwh_p_cwu', l: 'CWU', c: '#ec4899', s: false, h: true, p: 1 }
            ]
        },
        {
            id: 'c-temp',
            kpiId: 'temp_outdoor',
            title: (last) => `TEMP. ZEW. (°C)`,
            datasets: [
                { k: 'outdoor', l: 'Chwilowa', c: '#3b82f6', s: false, p: 1 },
                { k: 'out_avg', l: 'Średnia', c: '#93c5fd', s: false, p: 1 },
                { k: 'stop_heating', l: 'Stop grzania', c: '#f97316', s: true, p: 0, ignoreScale: true }
            ]
        },
        {
            id: 'c-curve',
            kpiId: 'curve',
            title: () => 'KRZYWA GRZEWCZA',
            options: { yMin: -10, yMax: 15 },
            datasets: [
                { k: 'heat_curve', l: 'Krzywa', c: '#fbbf24', s: true, p: 0 },
                { k: 'heat_offset', l: 'Przesunięcie', c: '#f87171', s: true, p: 0 }
            ]
        },
        {
            id: 'c-gm',
            kpiId: 'dm',
            title: () => 'STOPNIOMINUTY (SM)',
            options: { yMax: 100 },
            datasets: [
                { k: 'dm', l: 'Stopniominuty', c: '#facc15', s: false, p: 0 },
                { k: 'start_gm_level', l: 'Start sprężarki', c: '#ef4444', s: true, p: 0 },
                { k: 'start_add_heat_level', l: 'Start grzałki', c: '#f97316', s: true, p: 0, ignoreScale: true }
            ]
        },
        {
            id: 'c-hz',
            kpiId: 'compressor_hz',
            title: () => 'SPRĘŻARKA',
            options: { yMin: 0 },
            datasets: [
                { k: 'compressor_hz', l: 'Sprężarka (Hz)', c: '#10b981', s: true, p: 0 },
                { k: 'pump_speed', l: 'Pompa GP1 (%)', c: '#6366f1', s: true, p: 0 }
            ]
        },
        {
            id: 'c-flow',
            kpiId: 'supply',
            title: () => 'ZASILANIE / OBLICZONA (°C)',
            datasets: [
                { k: 'calc_flow', l: 'Obliczona', c: '#eab308', s: true, p: 1 },
                { k: 'bt25_temp', l: 'Zasilanie (BT25)', c: '#f87171', s: false, p: 1 },
                { k: 'room', l: 'Pokój (BT50)', c: '#10b981', s: false, p: 1 },
                { k: 'supply_line', l: 'BT2', c: '#ef4444', s: false, h: true, p: 1 },
                { k: 'return_line', l: 'BT3', c: '#3b82f6', s: false, h: true, p: 1 },
                { k: 'supply_line_eb101', l: 'EB101-BT12', c: '#f97316', s: false, h: true, p: 1 },
                { k: 'return_line_eb101', l: 'EB101-BT3', c: '#6366f1', s: false, h: true, p: 1 },
                { k: 'liquid_line', l: 'Rura cieczowa (EB101-BT15)', c: '#a855f7', s: false, h: true, p: 1 },
                { k: 'evap', l: 'Parownik (EB101-BT16)', c: '#fb7185', s: false, h: true, p: 1 },
                { k: 'hot_gas', l: 'Gorący gaz (EB101-BT14)', c: '#dc2626', s: false, h: true, p: 1 },
                { k: 'suction_gas', l: 'Gaz ssawny (EB101-BT17)', c: '#0ea5e9', s: false, h: true, p: 1 }
            ]
        },
        {
            id: 'c-pressure',
            kpiId: 'pressure',
            title: () => 'CIŚNIENIE (BAR)',
            options: { yMin: 0 },
            datasets: [
                { k: 'high_pressure', l: 'Wysokie (EB101-BP4)', c: '#eab308', s: true, p: 1 },
                { k: 'low_pressure', l: 'Niskie (EB101-BP8)', c: '#f87171', s: true, p: 1 },
            ]
        },
        {
            id: 'c-cwu',
            kpiId: 'cwu_mode',
            title: () => 'TEMP. CWU (°C)',
            datasets: [
                { l: 'Oszczędny', c: 'rgba(34, 197, 94, 0.02)', t: 'bar', yAxisID: 'y-work', isZone: 'yModeEco' },
                { l: 'Normalny', c: 'rgba(148, 163, 184, 0.12)', t: 'bar', yAxisID: 'y-work', isZone: 'yModeNormal' },
                { l: 'Luksusowy', c: 'rgba(251, 191, 36, 0.18)', t: 'bar', yAxisID: 'y-work', isZone: 'yModeLux' },
                { l: 'Przegrzew', c: 'rgba(239, 68, 68, 0.18)', t: 'bar', yAxisID: 'y-work', isZone: 'yModePeriodic' },
                { l: 'Ładowanie CWU', c: 'rgba(236, 72, 153, 0.7)', t: 'bar', yAxisID: 'y-work', isZone: 'yCwuCharging' },
                { k: 'cwu_upper', l: 'Góra BT7', c: '#ec4899', s: false, p: 1 },
                { k: 'cwu_load', l: 'Ładowanie BT6', c: '#fb7185', s: false, p: 1 },
                { k: 'cwu_target', l: 'Temp. docelowa (stop) dla trybu', c: 'rgba(167, 139, 250, 0.5)', s: true, p: 0 },
                { k: 'cwu_start', l: 'Temp. startowa dla trybu', c: 'rgba(56, 189, 248, 0.5)', s: true, p: 0 }
            ]
        },
        {
            id: 'c-live-power',
            kpiId: 'power',
            title: () => 'SZAC. POBÓR MOCY (kW)',
            options: { yMin: 0 },
            datasets: [
                { k: 'v_inst_power', l: 'Moc estymowana', c: '#10b981', s: true, p: 2 }
            ]
        },
        {
            id: 'c-daily-energy-prod',
            kpiId: 'production',
            title: () => `ENERGIA WYPRODUKOWANA (kWh)`,
            stacked: true,
            datasets: [
                { k: 'kwh_p_heat', l: 'Ogrzewanie', c: '#3b82f6', t: 'bar', p: 1 },
                { k: 'kwh_p_cwu', l: 'CWU', c: '#ec4899', t: 'bar', p: 1 }
            ]
        },
        {
            id: 'c-daily-energy-cons',
            kpiId: 'consumption',
            title: () => `SZAC. ENERGIA POBRANA (kWh)`,
            stacked: true,
            datasets: [
                { k: 'kwh_c_heat', l: 'Ogrzewanie', c: '#3b82f6', t: 'bar', p: 1 },
                { k: 'kwh_c_cwu', l: 'CWU', c: '#ec4899', t: 'bar', p: 1 }
            ]
        },
        {
            id: 'c-daily-cop',
            kpiId: 'cop',
            title: () => `SZAC. COP VS TEMP. ZEWNĘTRZNA`,
            stacked: false,
            datasets: [
                { k: 'cop_heat', l: 'COP Ogrzewanie', c: '#3b82f6', t: 'bar', yAxisID: 'y', p: 1 },
                { k: 'cop_cwu', l: 'COP CWU', c: '#ec4899', t: 'bar', yAxisID: 'y', p: 1 },
                { k: 'out_avg', l: 'Temp. Średnia (°C)', c: '#94a3b8', t: 'line', yAxisID: 'y-temp', p: 1 }
            ]
        },
        {
            id: 'c-daily-starts',
            kpiId: 'starts',
            title: () => `STARTY SPRĘŻARKI`,
            stacked: true,
            showLegend: true,
            datasets: [
                { l: 'Starty CO / CWU', k: 'starts_normal', c: '#3b82f6', t: 'bar', p: 0 },
                { l: 'Defrosty', k: 'starts_defrost', c: '#fbbf24', t: 'bar', p: 0 },
                { l: 'Restarty technologiczne', k: 'starts_restart', c: '#14b8a6', t: 'bar', p: 0 },
                { l: 'Nieustalone', k: 'starts_unknown', c: '#94a3b8', t: 'bar', p: 0 }
            ]
        },
        {
            id: 'c-daily-work',
            kpiId: 'op_time',
            title: () => `CZAS PRACY (h)`,
            stacked: true,
            datasets: [
                { k: 'work_h_heat', l: 'Ogrzewanie', c: '#3b82f6', t: 'bar', p: 1 },
                { k: 'work_h_cwu', l: 'CWU', c: '#ec4899', t: 'bar', p: 1 }
            ]
        }
    ],

    getStatusValue(s) {
        const calc = s.calculated;
        const last = s.last;
        if (!calc || !last) return 'BRAK DANYCH';

        if (calc.isDefrost) return 'DEFROST';
        if (calc.isOilReturn) return 'RESTART TECHNOLOGICZNY';
        if (last.cwu_mode_eff == 3) return 'GRZANIE CWU - PRZEGRZEW';
        if (isTemporaryLux(last) && calc.isCWU) return 'GRZANIE CWU - TYMCZASOWY LUKSUS';
        if (calc.isCWU) return 'GRZANIE CWU';
        if (calc.isCO) return 'GRZANIE CO';

        return 'OK';
    },

    getStatusClass(s) {
        const calc = s.calculated;
        const last = s.last;
        if (!calc || !last) return 'text-slate-500';
        if (calc.isDefrost) return 'text-yellow-500 font-black';
        if (calc.isOilReturn) return 'text-teal-500 font-bold';
        if (last.cwu_mode_eff == 3 || calc.isCWU) return 'text-red-500 font-black';
        if (calc.isCO) return 'text-blue-600 font-black';

        return 'text-slate-500';
    },

    getCycleMetrics(s) {
        if (!s.calculated) return '';
        const calc = s.calculated;

        const timeMs = calc.isRunningNow ? calc.currentUptimeMs : calc.currentDowntimeMs;
        const label = calc.isRunningNow ? "Czas pracy" : "Czas postoju";

        const hrs = Math.floor(timeMs / 3600000);
        const mins = Math.floor((timeMs % 3600000) / 60000);
        const timeStr = `${hrs}:${mins.toString().padStart(2, '0')}h`;

        const mode = calc.isRunningNow ? ` ${calc.currentCycleMode}` : '';
        let output = `${label}: ${timeStr}${mode}`;

        if (calc.isRunningNow) {
            if (calc.untilOilReturnMs != null) {
                const untilMs = calc.untilOilReturnMs;
                const untilH = Math.floor(untilMs / 3600000);
                const untilM = Math.floor((untilMs % 3600000) / 60000);
                output += `<br>Do restartu: ~${untilH}:${untilM.toString().padStart(2, '0')}h`;
            }
            output += `<br>Restartów: ${calc.rangeRestarts}`;
        }

        return output;
    },

    getDegreeMinutesStatus(s) {
        const last = s.last;
        const calc = s.calculated;

        if (!last || !calc) return '';

        const dm = Number(last.dm || 0);
        const startLevel = Number(last.start_gm_level || -60);
        const delta = (last.bt25_temp || 0) - (last.calc_flow || 0);

        let prediction = '';

        if (calc.isRunning) {
            if (calc.isCWU) {
                prediction = `Status: Grzanie CWU`;
            }
            else if (calc.isCO) {
                if (dm < 0) {
                    prediction = delta > 0
                        ? `Do wyłączenia: ~${Utils.formatTime(Math.round(Math.abs(dm) / delta))}`
                        : `Do wyłączenia: --:-- (nagrzewanie)`;
                }
            }
        }
        else if (dm > startLevel) {
            prediction = delta < 0
                ? `Do startu: ~${Utils.formatTime(Math.round((dm - startLevel) / Math.abs(delta)))}`
                : `Do startu: &infin; (nadwyżka ciepła)`;
        }

        const deltaStatus = `Delta: ${f(delta, 1)}`;
        return prediction ? `${deltaStatus}<br>${prediction}` : deltaStatus;
    }
};

// Escapowanie wartości tekstowych trafiających do innerHTML (KPI renderowane
// są przez TemplateManager.render -> innerHTML). Dane pochodzą z API myUplink,
// więc każdy ciąg z zewnątrz musi być bezpieczny jako treść HTML.
const escapeHtml = (text) => String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const f = (val, p = 1, fallback = '--') => {
    if (val === undefined || val === null || val === '') return fallback;
    if (typeof val === 'string') return escapeHtml(val);
    if (typeof val === 'number' && !isNaN(val)) return val.toFixed(p);
    return fallback;
};
