<template>
  <div v-if="isLoading || isError || points.length > 0">
    <div v-if="isLoading" class="bg-muted/30 h-60 animate-pulse rounded-lg"></div>

    <div
      v-else-if="isError"
      class="text-muted-foreground flex items-center justify-between gap-3 py-2 text-sm"
      role="alert"
    >
      {{ $t('pages.account.valuationHistory.loadError') }}
      <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
    </div>

    <template v-else>
      <div ref="containerRef" class="relative h-60 w-full">
        <div v-if="hasRanges" class="absolute top-0 right-0 z-10">
          <PillTabs v-model="range" :items="rangeItems" size="sm" />
        </div>

        <svg ref="svgRef" class="h-full w-full" role="img" :aria-label="$t('pages.account.valueChart.ariaLabel')" />

        <div
          v-show="tooltip.visible"
          ref="tooltipRef"
          class="pointer-events-none fixed z-50"
          :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }"
        >
          <ChartTooltip>
            <ChartTooltipHeader>{{ tooltip.dateLabel }}</ChartTooltipHeader>
            <ChartTooltipRow color="var(--primary)" :label="$t(tooltip.labelKey)" :value="tooltip.valueLabel" />
          </ChartTooltip>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { themeSignature } from '@/common/utils/color-theme';
import { ChartTooltip, ChartTooltipHeader, ChartTooltipRow } from '@/components/common/charts/chart-tooltip';
import { Button } from '@/components/lib/ui/button';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { useFormatCurrency } from '@/composable';
import { getChartColors } from '@/composable/charts/chart-colors';
import { formatAxisCurrency } from '@/composable/charts/format-axis-currency';
import {
  COMPACT_CHART_WIDTH_PX,
  formatTimeAxisLabel,
  getTimeAxisTicks,
} from '@/composable/charts/format-time-axis-label';
import { useChartTooltipPosition } from '@/composable/charts/use-chart-tooltip-position';
import { useAccountValuations } from '@/composable/data-queries/account-valuations';
import { useDateLocale } from '@/composable/use-date-locale';
import { areAmountsHidden, maskAmountText } from '@/js/helpers/formatters';
import type { AccountModel } from '@bt/shared/types';
import { useResizeObserver } from '@vueuse/core';
import * as d3 from 'd3';
import { differenceInCalendarDays } from 'date-fns';
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import type { AssetPurchase } from '../asset-purchase';
import {
  type ValueChartPoint,
  type ValueChartRange,
  buildValueChartPoints,
  clipPointsToRange,
  collapseNearbyPoints,
  getAvailableRanges,
  getDefaultRange,
  getRangeStart,
} from '../value-chart-points';

const props = defineProps<{
  account: AccountModel;
  purchase?: AssetPurchase | null;
  /** A dashed reference level, e.g. the total cost. */
  costLine?: { value: number; label: string } | null;
}>();

const MIN_PX_PER_X_TICK = 90;
const AREA_OPACITY = 0.15;
const Y_PADDING = 0.1;
const CARRIED_HOVER_PX = 12;
const MIN_POINT_GAP_PX = 6;
/** Plot height kept free of data under the range picker, room for the cost line's label included. */
const RANGE_PICKER_HEADROOM_PX = 40;

const { locale, t } = useI18n();
const { format } = useDateLocale();
const { formatAccountAmount, getCurrencySymbol } = useFormatCurrency();

const { valuations, isLoading, isError, refetch } = useAccountValuations({ accountId: () => props.account.id });
const today = new Date();
const allPoints = computed(() =>
  buildValueChartPoints({
    valuations: valuations.value,
    currentValue: props.account.currentBalance,
    today,
    purchase: props.purchase,
  }),
);

const availableRanges = computed(() => getAvailableRanges({ points: allPoints.value, today }));
const selectedRange = ref<ValueChartRange | null>(null);
const range = computed({
  get: () =>
    selectedRange.value && availableRanges.value.includes(selectedRange.value)
      ? selectedRange.value
      : getDefaultRange({ points: allPoints.value, today }),
  set: (value: string) =>
    (selectedRange.value = availableRanges.value.find((available) => available === value) ?? null),
});
const rangeItems = computed(() =>
  availableRanges.value.map((value) => ({ value, label: t(`pages.account.valueChart.ranges.${value}`) })),
);
const hasRanges = computed(() => rangeItems.value.length > 1);
const points = computed(() =>
  clipPointsToRange({ points: allPoints.value, from: getRangeStart({ range: range.value, today }) }),
);

const containerRef = ref<HTMLDivElement | null>(null);
const svgRef = ref<SVGSVGElement | null>(null);
const tooltipRef = ref<HTMLDivElement | null>(null);

const tooltipLabelKey = ({ point }: { point?: ValueChartPoint }) => {
  if (point?.kind === 'carried') return 'pages.account.valueCard.title';
  if (point?.kind === 'purchase') return 'pages.account.asset.purchase.price';
  return 'pages.account.valueChart.tooltipValue';
};

const formatAmount = ({ amount }: { amount: number }) =>
  maskAmountText({ text: formatAccountAmount({ amount, account: props.account }) });

const axisSymbol = () => props.account.currencyMeta?.symbol || getCurrencySymbol(props.account.currencyCode);

const tooltip = reactive({ visible: false, x: 0, y: 0, dateLabel: '', valueLabel: '', labelKey: tooltipLabelKey({}) });

const { updateTooltipPosition } = useChartTooltipPosition({ containerRef, tooltipRef, tooltip, strategy: 'fixed' });

const renderChart = () => {
  const clipped = points.value;
  if (!svgRef.value || !containerRef.value || clipped.length === 0) return;

  const colors = getChartColors();
  const svg = d3.select(svgRef.value);
  svg.selectAll('*').remove();

  const width = containerRef.value.clientWidth;
  const height = containerRef.value.clientHeight;
  const isCompact = width < COMPACT_CHART_WIDTH_PX;
  const margin = { top: 16, right: 16, bottom: 28, left: isCompact ? 52 : 64 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;
  if (innerWidth <= 0 || innerHeight <= 0) return;
  const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

  const first = clipped[0]!.date;
  const last = clipped.at(-1)!.date;
  const xScale = d3.scaleTime().domain([first, last]).range([0, innerWidth]);
  const x = (p: ValueChartPoint) => xScale(p.date);
  const data = collapseNearbyPoints({ points: clipped, x, minGapPx: MIN_POINT_GAP_PX });
  const spanDays = differenceInCalendarDays(last, first);
  const maxXTicks = Math.max(2, Math.floor(innerWidth / MIN_PX_PER_X_TICK));

  // A line that starts at the purchase has no zero point, so the axis zooms in on the values instead of flattening them.
  const levels = [...clipped.map((p) => p.value), ...(props.costLine ? [props.costLine.value] : [])];
  const low = d3.min(levels) ?? 0;
  const high = d3.max(levels) ?? 0;
  const padding = (high - low || high) * Y_PADDING || 1;
  const yScale = d3
    .scaleLinear()
    .domain([low > 0 ? Math.max(0, low - padding) : low, high + padding])
    .nice()
    .range([innerHeight, 0]);
  if (hasRanges.value) {
    // Stretches the axis up so the data tops out below the range picker while the grid still fills the plot.
    const [domainLow, domainHigh] = yScale.domain() as [number, number];
    const stretch = innerHeight / Math.max(1, innerHeight - RANGE_PICKER_HEADROOM_PX);
    yScale.domain([domainLow, domainLow + (domainHigh - domainLow) * stretch]).nice();
  }
  const baseline = yScale(Math.max(0, yScale.domain()[0]!));

  g.append('g')
    .call(
      d3
        .axisLeft(yScale)
        .ticks(4)
        .tickSize(-innerWidth)
        .tickFormat((d) => formatAxisCurrency({ value: d as number, symbol: axisSymbol() })),
    )
    .call((axis) => {
      axis.select('.domain').remove();
      axis.selectAll('.tick line').attr('stroke', colors.grid).attr('stroke-opacity', 0.5);
      axis
        .selectAll('.tick text')
        .attr('x', -margin.left)
        .attr('text-anchor', 'start')
        .attr('fill', colors.text)
        .style('font-size', '12px');
    });

  const xAxis = d3
    .axisBottom<Date>(xScale)
    // A span of a few days would otherwise tick by hours and repeat the same day label.
    .ticks(getTimeAxisTicks({ spanDays, maxTicks: maxXTicks }))
    .tickSizeOuter(0)
    .tickFormat((d) => formatTimeAxisLabel({ date: d, spanDays, format }));

  g.append('g')
    .attr('transform', `translate(0,${innerHeight})`)
    .call(xAxis)
    .call((axis) => {
      axis.select('.domain').attr('stroke', colors.grid);
      axis.selectAll('.tick line').remove();
      axis.selectAll('.tick text').attr('fill', colors.text).style('font-size', '12px');
    });

  const y = (p: ValueChartPoint) => yScale(p.value);

  g.append('path')
    .datum(data)
    .attr('fill', colors.primary)
    .attr('fill-opacity', AREA_OPACITY)
    .attr('d', d3.area<ValueChartPoint>().x(x).y0(baseline).y1(y).curve(d3.curveStepAfter));
  g.append('path')
    .datum(data)
    .attr('fill', 'none')
    .attr('stroke', colors.primary)
    .attr('stroke-width', 2.5)
    .attr('stroke-linejoin', 'round')
    .attr('d', d3.line<ValueChartPoint>().x(x).y(y).curve(d3.curveStepAfter));

  if (props.costLine) {
    const costY = yScale(props.costLine.value);
    const amount = formatAmount({ amount: props.costLine.value });
    g.append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', costY)
      .attr('y2', costY)
      .attr('stroke', colors.text)
      .attr('stroke-dasharray', '4 4');
    g.append('text')
      .attr('x', innerWidth)
      .attr('y', costY - 6)
      .attr('text-anchor', 'end')
      .attr('fill', colors.text)
      .style('font-size', '12px')
      .text(isCompact ? props.costLine.label : `${props.costLine.label} ${amount}`);
  }

  const valuationPoints = data.filter((p) => p.kind === 'valuation' || p.kind === 'purchase');
  const hoverPoints = data.filter((p) => p.kind !== 'start' && p.kind !== 'carried');
  g.selectAll<SVGCircleElement, ValueChartPoint>('circle.valuation')
    .data(valuationPoints)
    .join('circle')
    .attr('class', 'valuation')
    .attr('cx', x)
    .attr('cy', y)
    .attr('r', 3.5)
    .attr('fill', (p) => (p.kind === 'purchase' ? colors.card : colors.primary))
    .attr('stroke', (p) => (p.kind === 'purchase' ? colors.primary : colors.card))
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
  const carriedPoint = data.at(-1)?.kind === 'carried' ? data.at(-1) : undefined;
  const bisectInEffect = d3.bisector((p: ValueChartPoint) => p.date).right;

  g.append('rect')
    .attr('width', innerWidth)
    .attr('height', innerHeight)
    .attr('fill', 'transparent')
    .on('pointermove', (event: PointerEvent) => {
      const [mouseX] = d3.pointer(event);
      const index = bisectInEffect(hoverPoints, xScale.invert(mouseX)) - 1;
      const point = carriedPoint && innerWidth - mouseX <= CARRIED_HOVER_PX ? carriedPoint : hoverPoints[index];
      if (!point) {
        tooltip.visible = false;
        hoverDot.style('opacity', 0);
        return;
      }
      hoverDot.attr('cx', x(point)).attr('cy', y(point)).style('opacity', 1);
      tooltip.dateLabel = format(point.date, 'MMM d, yyyy');
      tooltip.labelKey = tooltipLabelKey({ point });
      tooltip.valueLabel = formatAmount({ amount: point.value });
      tooltip.visible = true;
      updateTooltipPosition(event);
    })
    .on('pointerleave', () => {
      tooltip.visible = false;
      hoverDot.style('opacity', 0);
    });
};

useResizeObserver(containerRef, renderChart);

watch(
  [
    points,
    () => props.account.currencyCode,
    () => props.account.currencyMeta,
    () => props.costLine,
    themeSignature,
    locale,
    areAmountsHidden,
  ],
  renderChart,
  {
    deep: true,
    flush: 'post',
  },
);
</script>
