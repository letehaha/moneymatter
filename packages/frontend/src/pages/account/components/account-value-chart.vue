<template>
  <div v-if="isLoading || points.length > 0" class="bg-card rounded-2xl border p-5 shadow-xs">
    <div class="mb-4 flex items-center gap-2">
      <ChartLineIcon class="text-muted-foreground size-4" />
      <h3 class="text-sm font-semibold tracking-tight">{{ $t('pages.account.valueChart.title') }}</h3>
    </div>

    <div v-if="isLoading" class="bg-muted/30 h-56 animate-pulse rounded-lg"></div>

    <div v-else ref="containerRef" class="relative h-56 w-full">
      <svg ref="svgRef" class="h-full w-full" role="img" :aria-label="$t('pages.account.valueChart.ariaLabel')" />

      <div
        v-show="tooltip.visible"
        ref="tooltipRef"
        class="pointer-events-none fixed z-50"
        :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }"
      >
        <ChartTooltip>
          <ChartTooltipHeader>{{ tooltip.dateLabel }}</ChartTooltipHeader>
          <ChartTooltipRow
            color="var(--primary)"
            :label="$t(tooltip.isCarried ? 'pages.account.valueCard.title' : 'pages.account.valueChart.tooltipValue')"
            :value="tooltip.valueLabel"
          />
        </ChartTooltip>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { currentTheme } from '@/common/utils/color-theme';
import { ChartTooltip, ChartTooltipHeader, ChartTooltipRow } from '@/components/common/charts/chart-tooltip';
import { useFormatCurrency } from '@/composable';
import { getChartColors } from '@/composable/charts/chart-colors';
import { formatAxisCurrency } from '@/composable/charts/format-axis-currency';
import { formatTimeAxisLabel } from '@/composable/charts/format-time-axis-label';
import { useChartTooltipPosition } from '@/composable/charts/use-chart-tooltip-position';
import { useAccountValuations } from '@/composable/data-queries/account-valuations';
import { useDateLocale } from '@/composable/use-date-locale';
import { areAmountsHidden, maskAmountText } from '@/js/helpers/formatters';
import { ChartLineIcon } from '@lucide/vue';
import { useResizeObserver } from '@vueuse/core';
import * as d3 from 'd3';
import { addDays, differenceInCalendarDays, subDays } from 'date-fns';
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { type ValueChartPoint, buildValueChartPoints } from '../value-chart-points';

const props = defineProps<{
  accountId: string;
  currencyCode: string;
  currentValue: number;
}>();

const MIN_PX_PER_X_TICK = 90;
const NARROW_WIDTH_PX = 400;
const AREA_OPACITY = 0.15;
const Y_HEADROOM = 1.05;
const CARRIED_HOVER_PX = 12;

const { locale } = useI18n();
const { format } = useDateLocale();
const { formatAmountByCurrencyCode, getCurrencySymbol } = useFormatCurrency();

const { valuations, isLoading } = useAccountValuations({ accountId: () => props.accountId });
const points = computed(() =>
  buildValueChartPoints({ valuations: valuations.value, currentValue: props.currentValue, today: new Date() }),
);

const containerRef = ref<HTMLDivElement | null>(null);
const svgRef = ref<SVGSVGElement | null>(null);
const tooltipRef = ref<HTMLDivElement | null>(null);

const tooltip = reactive({ visible: false, x: 0, y: 0, dateLabel: '', valueLabel: '', isCarried: false });

const { updateTooltipPosition } = useChartTooltipPosition({ containerRef, tooltipRef, tooltip, strategy: 'fixed' });

const renderChart = () => {
  const data = points.value;
  if (!svgRef.value || !containerRef.value || data.length === 0) return;

  const colors = getChartColors();
  const svg = d3.select(svgRef.value);
  svg.selectAll('*').remove();

  const width = containerRef.value.clientWidth;
  const height = containerRef.value.clientHeight;
  const margin = { top: 16, right: 16, bottom: 28, left: width < NARROW_WIDTH_PX ? 52 : 64 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;
  const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

  const first = data[0]!.date;
  const last = data.at(-1)!.date;
  const isSinglePoint = first.getTime() === last.getTime();
  const xDomain = isSinglePoint ? [subDays(first, 1), addDays(last, 1)] : [first, last];
  const xScale = d3.scaleTime().domain(xDomain).range([0, innerWidth]);
  const spanDays = differenceInCalendarDays(last, first);

  const values = data.map((p) => p.value);
  const yScale = d3
    .scaleLinear()
    .domain([Math.min(0, d3.min(values) ?? 0), (d3.max(values) ?? 0) * Y_HEADROOM || 1])
    .nice()
    .range([innerHeight, 0]);

  g.append('g')
    .call(
      d3
        .axisLeft(yScale)
        .ticks(4)
        .tickSize(-innerWidth)
        .tickFormat((d) => formatAxisCurrency({ value: d as number, symbol: getCurrencySymbol(props.currencyCode) })),
    )
    .call((axis) => {
      axis.select('.domain').remove();
      axis.selectAll('.tick line').attr('stroke', colors.grid).attr('stroke-opacity', 0.5);
      axis.selectAll('.tick text').attr('fill', colors.text).style('font-size', '12px');
    });

  const xAxis = d3
    .axisBottom<Date>(xScale)
    .ticks(Math.max(2, Math.floor(innerWidth / MIN_PX_PER_X_TICK)))
    .tickSizeOuter(0)
    .tickFormat((d) => formatTimeAxisLabel({ date: d, spanDays, format }));
  if (isSinglePoint) xAxis.tickValues([first]);

  g.append('g')
    .attr('transform', `translate(0,${innerHeight})`)
    .call(xAxis)
    .call((axis) => {
      axis.select('.domain').attr('stroke', colors.grid);
      axis.selectAll('.tick line').remove();
      axis.selectAll('.tick text').attr('fill', colors.text).style('font-size', '12px');
    });

  const x = (p: ValueChartPoint) => xScale(p.date);
  const y = (p: ValueChartPoint) => yScale(p.value);

  g.append('path')
    .datum(data)
    .attr('fill', colors.primary)
    .attr('fill-opacity', AREA_OPACITY)
    .attr('d', d3.area<ValueChartPoint>().x(x).y0(yScale(0)).y1(y).curve(d3.curveStepAfter));
  g.append('path')
    .datum(data)
    .attr('fill', 'none')
    .attr('stroke', colors.primary)
    .attr('stroke-width', 2.5)
    .attr('stroke-linejoin', 'round')
    .attr('d', d3.line<ValueChartPoint>().x(x).y(y).curve(d3.curveStepAfter));

  const valuationPoints = data.filter((p) => !p.carried);
  g.selectAll<SVGCircleElement, ValueChartPoint>('circle.valuation')
    .data(valuationPoints)
    .join('circle')
    .attr('class', 'valuation')
    .attr('cx', x)
    .attr('cy', y)
    .attr('r', 3.5)
    .attr('fill', colors.primary)
    .attr('stroke', colors.card)
    .attr('stroke-width', 2);

  const hoverDot = g
    .append('circle')
    .attr('r', 5)
    .attr('fill', colors.primary)
    .attr('stroke', colors.card)
    .attr('stroke-width', 2)
    .style('opacity', 0)
    .style('pointer-events', 'none');

  // The value in effect at a date is the latest valuation on or before it. The carried point sits on the
  // domain's right edge, so the hover snaps to it within CARRIED_HOVER_PX of that edge.
  const carriedPoint = data.at(-1)?.carried ? data.at(-1) : undefined;
  const bisectInEffect = d3.bisector((p: ValueChartPoint) => p.date).right;

  g.append('rect')
    .attr('width', innerWidth)
    .attr('height', innerHeight)
    .attr('fill', 'transparent')
    .on('pointermove', (event: PointerEvent) => {
      const [mouseX] = d3.pointer(event);
      const index = Math.max(0, bisectInEffect(valuationPoints, xScale.invert(mouseX)) - 1);
      const point = carriedPoint && innerWidth - mouseX <= CARRIED_HOVER_PX ? carriedPoint : valuationPoints[index];
      if (!point) return;
      hoverDot.attr('cx', x(point)).attr('cy', y(point)).style('opacity', 1);
      tooltip.dateLabel = format(point.date, 'MMM d, yyyy');
      tooltip.isCarried = !!point.carried;
      tooltip.valueLabel = maskAmountText({
        text: formatAmountByCurrencyCode({ amount: point.value, currencyCode: props.currencyCode }),
      });
      tooltip.visible = true;
      updateTooltipPosition(event);
    })
    .on('pointerleave', () => {
      tooltip.visible = false;
      hoverDot.style('opacity', 0);
    });
};

useResizeObserver(containerRef, renderChart);

watch([points, () => props.currencyCode, currentTheme, locale, areAmountsHidden], renderChart, {
  deep: true,
  flush: 'post',
});
</script>
