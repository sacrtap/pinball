'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useEntryStore } from '@/lib/stores/entry-store';
import { BASE_BET, LIT_COUNT, PHASE_BET_FACTOR, computeReward, isHit, planBet } from '@/lib/rules';
import { enqueue } from '@/lib/offline/outbox';
import { TouchButton } from '@/components/ui/TouchButton';
import { Card } from '@/components/ui/Card';
import { PhaseBadge } from '@/components/machine/PhaseBadge';
import type { PhaseEstimate } from '@/lib/predict/phase';
import { MultiplierPicker } from './MultiplierPicker';
import { HoleBoard } from './HoleBoard';
import { ExtraBetStepper } from './ExtraBetStepper';
import { PowerPicker } from './PowerPicker';
import { RecommendCard, type Recommendation } from './RecommendCard';
import { ProfitPlanDialog } from './ProfitPlanDialog';
import { BackButton } from '@/components/ui/BackButton';

export interface SessionOverview {
  roundCount: number;
  totalBet: number;
  totalWin: number;
  cards: number;
}

/** 单页对局录入；提交后软重置并沿用上局倍率。 */
export function EntryWizard({
  sessionId,
  machineId,
  overview,
  phase,
  profitTarget,
}: {
  sessionId: string;
  machineId: string;
  overview: SessionOverview;
  phase: PhaseEstimate;
  profitTarget: number;
}) {
  const store = useEntryStore();
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const submittingRef = useRef(false);
  const requestVersion = useRef(0);
  const { multiplier, litHoles, extraBet, power, landHole } = store;
  const recommendationContext = store.recommendationContext;
  const setRecommendation = store.setRecommendation;
  const recommendation = store.recommendation;
  const recMatchesContext = recommendationContext !== null && recommendationContext.machineId === machineId &&
    recommendationContext.multiplier === multiplier &&
    recommendationContext.litHoles.length === litHoles.length &&
    recommendationContext.litHoles.every((hole) => litHoles.includes(hole));
  const recData: Recommendation | null = recommendation && recMatchesContext
    ? {
        mode: recommendation.degraded ? 'prior' : 'thompson',
        degraded: recommendation.degraded,
        thompsonPower: recommendation.thompsonPower,
        argmaxPower: recommendation.argmaxPower,
        bestArmProb: recommendation.bestArmProb,
        channelProb: recommendation.channelProb,
        litHitProb: recommendation.litHitProb,
      }
    : null;
  const netSoFar = overview.totalWin - overview.totalBet;
  const targetProgress = Math.min(1, Math.max(0, netSoFar / profitTarget));
  const suggestedTotalBet = recData?.litHitProb != null && multiplier
    ? planBet({
        hitProb: recData.litHitProb,
        multiplier,
        profitTarget,
        netSoFar,
        phaseFactor: PHASE_BET_FACTOR[phase.phase],
        degraded: recData.degraded,
      })
    : null;
  const litMax = multiplier ? LIT_COUNT[multiplier] : 0;

  useEffect(() => {
    const version = ++requestVersion.current;
    if (!multiplier || litHoles.length === 0) return;
    if (recommendation && recMatchesContext) return;
    const context = { machineId, multiplier, litHoles: [...litHoles] };
    void fetch('/api/recommend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(context),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (version === requestVersion.current && d?.thompsonPower) {
          setRecommendation(d, context);
        }
      })
      .catch(() => {});
    return () => {
      requestVersion.current += 1;
    };
  }, [multiplier, litHoles, machineId, recommendation, setRecommendation, recMatchesContext]);

  async function submit() {
    if (submittingRef.current || !multiplier || litHoles.length === 0 || !power || landHole === null) return;
    submittingRef.current = true;
    setSubmitting(true);
    const clientRequestId = crypto.randomUUID();
    const rec = recMatchesContext ? store.recommendation : null;
    const payload = {
      sessionId,
      machineId,
      multiplier,
      litHoles,
      baseBet: BASE_BET,
      extraBet,
      power,
      landHole,
      clientRequestId,
      recommendedPower: rec?.thompsonPower ?? null,
      recommendMode: rec?.degraded ? 'prior' : rec ? 'thompson' : null,
      predictedHitProb: rec?.litHitProb ?? null,
    };

    try {
      if (navigator.onLine) {
        try {
          const res = await fetch('/api/rounds', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (res.ok) {
            store.reset();
            router.refresh();
            return;
          }
        } catch {
          // 落到 outbox
        }
      }
      enqueue(payload);
      store.reset();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4 pb-[calc(9rem+env(safe-area-inset-bottom))]">
      <BackButton href={`/machine/${machineId}`} label="返回机台" />
      <div className="space-y-2 rounded-xl border border-[var(--border)] p-2">
        <div className="grid grid-cols-4 gap-2 text-center text-xs">
          <Stat label="局数" value={overview.roundCount} />
          <Stat label="投入" value={overview.totalBet} />
          <Stat label="中奖" value={overview.totalWin} />
          <Stat label="净盈亏" value={netSoFar} accent />
        </div>
        <TouchButton
          variant="ghost"
          size="sm"
          block
          onClick={() => setPlanOpen(true)}
          aria-label={`查看盈利计划：净盈亏 ${netSoFar}，目标 ${profitTarget} 珠`}
        >
          <span className="block w-full space-y-1">
            <span className="flex items-center justify-between text-[10px] text-[var(--muted)]">
              <span>盈利目标 {netSoFar}/{profitTarget} 珠</span>
              <span className="tabular-nums">{Math.round(targetProgress * 100)}%</span>
            </span>
            <span className="block h-1.5 w-full rounded-full bg-[var(--border)]">
              <span
                className="block h-1.5 rounded-full bg-[var(--accent)]"
                style={{ width: `${targetProgress * 100}%` }}
              />
            </span>
          </span>
        </TouchButton>
      </div>
      <PhaseBadge estimate={phase} />

      <Card className="space-y-2 px-1.5">
        <h2 className="font-semibold">倍率与亮灯</h2>
        <MultiplierPicker value={multiplier} onChange={store.setMultiplier} />
        {multiplier ? (
          <>
            <p className="text-sm text-[var(--muted)]">
              最多选 {litMax} 个亮灯通道（已选 {litHoles.length}/{litMax}），选 1 个即可录入
              {litHoles.length === litMax && ' · 已选满，取消已选可更换'}
            </p>
            <HoleBoard mode="lit" value={litHoles} onChange={(hole) => store.toggleLitHole(hole, litMax)} maxSelect={litMax} />
          </>
        ) : <p className="text-sm text-[var(--muted)]">请先选择倍率，再选择亮灯通道。</p>}
      </Card>

      <Card className="space-y-3">
        <h2 className="font-semibold">发力建议与加注</h2>
        {recData ? (
          <RecommendCard data={recData} totalBet={BASE_BET + extraBet} multiplier={multiplier ?? 1} suggestedBet={suggestedTotalBet} />
        ) : (
          <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-4 text-center text-xs text-[var(--muted)]">
            {multiplier && litHoles.length > 0 ? '推荐加载中或暂不可用' : '选择倍率和亮灯后获取推荐'}
          </p>
        )}
        <ExtraBetStepper value={extraBet} onChange={store.setExtraBet} suggestedTotalBet={suggestedTotalBet} />
        <TouchButton variant="secondary" size="sm" onClick={() => setPlanOpen(true)}>
          查看盈利计划
        </TouchButton>
        <div className="space-y-1">
          <p className="text-sm font-medium">实际发力</p>
          <PowerPicker value={power} onChange={store.setPower} recommended={recMatchesContext ? store.recommendation?.thompsonPower : null} />
        </div>
      </Card>

      <Card className="space-y-2 px-1.5">
        <h2 className="font-semibold">12 通道概率与实际落点</h2>
        <div className="flex flex-wrap gap-3 text-xs text-[var(--muted)]">
          <span>★ 亮灯通道</span><span>落点框 = 当前实际落点</span>
        </div>
        <HoleBoard
          mode="map"
          value={landHole === null ? [] : [landHole]}
          onChange={store.setLandHole}
          litHoles={litHoles}
          probabilities={recData?.channelProb?.length === 12 ? recData.channelProb : undefined}
        />
        {recData?.channelProb?.length !== 12 ? (
          <p className="text-sm text-[var(--muted)]">本机概率暂不可用；仍可在通道图选择实际落点。</p>
        ) : (
          <p className="text-xs text-[var(--muted)]">通道数字下方为当前推荐对应的落点概率。</p>
        )}
        {landHole !== null && multiplier && (
          <section aria-label="本局结果" className="rounded-xl border border-[var(--border)] p-3 text-center" aria-live="polite">
            <div className={`text-2xl font-bold ${isHit(landHole, litHoles) ? 'text-[var(--success)]' : 'text-[var(--muted)]'}`}>
              {isHit(landHole, litHoles) ? '命中' : '未中'}
            </div>
            <p className="mt-1 text-sm text-[var(--muted)]">
              落点 {landHole} 号 · 本局投入 {BASE_BET + extraBet} 珠 · 奖励 {computeReward(BASE_BET + extraBet, multiplier, isHit(landHole, litHoles))} 珠
            </p>
            <p className="mt-1 text-xs text-[var(--muted)]">亮灯 {litHoles.join('、')}</p>
          </section>
        )}
      </Card>

      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 px-4 pt-2 pb-2 backdrop-blur">
        <div className="mx-auto max-w-2xl space-y-1">
          <p className="text-center text-xs text-[var(--muted)]" aria-live="polite">
            {!multiplier ? '还缺倍率' : !litHoles.length ? '还缺亮灯通道' : !power ? '还缺实际发力' : landHole === null ? '还缺实际落点' : '录入信息完整，可以提交'}
          </p>
          <TouchButton block loading={submitting} disabled={!multiplier || !litHoles.length || !power || landHole === null} onClick={submit}>
            提交本局
          </TouchButton>
        </div>
      </div>
      <ProfitPlanDialog
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        sessionId={sessionId}
        machineId={machineId}
        profitTarget={profitTarget}
        netSoFar={netSoFar}
        phase={phase}
      />
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div>
      <div className="text-[10px] text-[var(--muted)]">{label}</div>
      <div className={`font-bold ${accent ? (value >= 0 ? 'text-[var(--success)]' : 'text-[var(--error)]') : ''}`}>
        {value}
      </div>
    </div>
  );
}
