import { CONFIG } from './config.js';
import { Utils } from './utils.js';

export function buildStartBreakdown(processedData) {
    const hourly = new Map();
    const maxGapMs = CONFIG.refreshIntervalMs + 120000;

    for (let i = 1; i < processedData.length; i++) {
        const current = processedData[i];
        const previous = processedData[i - 1];
        if (current.starts == null || previous.starts == null) continue;

        const currentStarts = Number(current.starts);
        const previousStarts = Number(previous.starts);
        if (!Number.isFinite(currentStarts) || !Number.isFinite(previousStarts) ||
            currentStarts - previousStarts !== 1) continue;

        const ts = Utils.recordTime(current);
        const gap = ts - Utils.recordTime(previous);
        if (!Number.isFinite(ts) || !Number.isFinite(gap) || gap <= 0 || gap > maxGapMs) continue;

        const previousPrevious = processedData[i - 2];
        const previousRestart = previous.workState?.isDefrost || previous.workState?.isOilReturn;
        const previousGap = previousPrevious ? Utils.recordTime(previous) - Utils.recordTime(previousPrevious) : NaN;
        const previousHadNoStart = previousPrevious?.starts != null &&
            Number(previousPrevious.starts) === previousStarts &&
            previousGap > 0 && previousGap <= maxGapMs;
        const restartState = current.workState?.isDefrost || current.workState?.isOilReturn
            ? current.workState
            : previousRestart && previousHadNoStart ? previous.workState : null;

        let category;
        if (restartState?.isDefrost) {
            category = 'starts_defrost';
        } else if (restartState?.isOilReturn) {
            category = 'starts_restart';
        } else if (!previousRestart && previous.compressor_hz != null && current.compressor_hz != null &&
            Number(previous.compressor_hz) === 0 && Number(current.compressor_hz) > 0) {
            category = 'starts_normal';
        } else {
            continue;
        }

        const hour = Math.floor(ts / CONFIG.DATA.MS_PER_HOUR) * CONFIG.DATA.MS_PER_HOUR;
        const counts = hourly.get(hour) || { starts_normal: 0, starts_defrost: 0, starts_restart: 0 };
        counts[category]++;
        hourly.set(hour, counts);
    }

    return hourly;
}

export function prepareHistoryData(hourlyData, activeFrame, minDate, maxDate, startBreakdown = new Map()) {
    const config = CONFIG.TIME_FRAMES[activeFrame || '24h'];
    const startTime = minDate.getTime();
    const endTime = maxDate.getTime();

    const result = [];
    for (const d of hourlyData) {
        const itemTs = Utils.parseTs(d.ts);
        if (itemTs >= startTime && itemTs <= endTime) {
            const counts = startBreakdown.get(itemTs);
            const total = Number(d.starts) || 0;
            const classified = counts ? counts.starts_normal + counts.starts_defrost + counts.starts_restart : 0;
            const usable = counts && classified <= total ? counts : null;
            result.push({
                ...d,
                ts: new Date(itemTs),
                starts_normal: usable?.starts_normal || 0,
                starts_defrost: usable?.starts_defrost || 0,
                starts_restart: usable?.starts_restart || 0,
                starts_unknown: usable ? total - classified : total
            });
        }
    }

    let aggregated = result;
    if (config.agg === 'daily') {
        aggregated = Utils.aggregateHourlyToDaily(result);
    } else if (config.agg === 'monthly') {
        aggregated = Utils.aggregateHourlyToMonthly(result);
    }

    // ts bywa Date (godziny) lub tekstem YYYY-MM-DD (dni/miesiące), więc samo odejmowanie dałoby NaN
    return aggregated.sort((a, b) => Utils.parseTs(a.ts) - Utils.parseTs(b.ts));
}
