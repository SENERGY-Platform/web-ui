/*
 * Copyright 2026 InfAI (CC SES)
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { ChartData, ChartOptions, Scale, TooltipItem } from 'chart.js';
import { format } from 'date-fns';
import { defaultSeriesColor, legendLook, timeAxisLook, withOpacity, xZoom, yAxisLook } from 'src/app/core/charts/chart-look';
import { htmlTooltip, TooltipView } from 'src/app/core/charts/chart-tooltip';
import { googlePalette } from 'src/app/core/charts/google-look';
import { numberLabel } from './floorplan-markers';
import { HistoryRange, ValueHistory } from './floorplan-value-history';

export const valueHistoryDateFormat = 'dd.MM.yyyy HH:mm:ss';
/** Up to this many readings every one is marked, so a rarely sending device does not look as if it measured in between. */
const markedPoints = 60;

export interface ValueHistoryChart {
    data: ChartData<'line', { x: number; y: number }[]>;
    options: ChartOptions<'line'>;
}

function lineColor(index: number, count: number): string {
    return count === 1 ? defaultSeriesColor : googlePalette[index % googlePalette.length];
}

/** The hovered moment with the value every line has there. */
export function valueHistoryTooltip(history: ValueHistory, names: string[], unit: string, items: TooltipItem<'line'>[]): TooltipView | undefined {
    if (items.length === 0) {
        return undefined;
    }
    return {
        title: format(history.lines[items[0].datasetIndex].points[items[0].dataIndex].x, valueHistoryDateFormat),
        rows: items.map(item => {
            const y = history.lines[item.datasetIndex].points[item.dataIndex].y;
            return {
                color: lineColor(item.datasetIndex, history.lines.length),
                label: names[item.datasetIndex],
                value: history.states === undefined ? (numberLabel(y) + ' ' + unit).trim() : history.states[y],
            };
        }),
    };
}

/** Lines over the period; dragging across the chart hands the marked period to select. */
export function valueHistoryChart(history: ValueHistory, names: string[], unit: string, range: HistoryRange, select: (range: HistoryRange) => void): ValueHistoryChart {
    const states = history.states;
    const y = yAxisLook(states === undefined ? unit : '');
    const zoom = xZoom(false);
    return {
        data: {
            datasets: history.lines.map((line, index) => {
                const color = withOpacity(lineColor(index, history.lines.length));
                return {
                    label: names[index],
                    data: line.points,
                    borderColor: color,
                    backgroundColor: color,
                    borderWidth: 2,
                    stepped: states === undefined ? false : 'before' as const,
                    pointRadius: states === undefined && line.points.length <= markedPoints ? 3 : 0,
                    pointHoverRadius: 4,
                };
            }),
        },
        options: {
            animation: false,
            maintainAspectRatio: false,
            interaction: { mode: 'nearest', axis: 'x', intersect: false },
            scales: {
                x: { ...timeAxisLook(), min: range.from, max: range.to },
                y: states === undefined
                    ? { ...y, ticks: { ...y.ticks, callback: (value: string | number) => numberLabel(Number(value)) } }
                    : {
                        ...y,
                        min: -0.5,
                        max: states.length - 0.5,
                        afterBuildTicks: (scale: Scale) => {
                            scale.ticks = states.map((_, value) => ({ value }));
                        },
                        ticks: { ...y.ticks, autoSkip: true, callback: (value: string | number) => states[Number(value)] },
                    },
            },
            plugins: {
                legend: legendLook(history.lines.length > 1) as any,
                tooltip: { enabled: false, external: htmlTooltip(items => valueHistoryTooltip(history, names, unit, items)) },
                zoom: {
                    zoom: {
                        ...zoom.zoom,
                        // a click is not a selection
                        drag: { ...zoom.zoom?.drag, threshold: 8 },
                        onZoomComplete: ({ chart }) => select({ from: Math.round(chart.scales['x'].min), to: Math.round(chart.scales['x'].max) }),
                    },
                },
            },
        },
    };
}
