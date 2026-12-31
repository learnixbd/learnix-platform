import React, { useEffect, useMemo } from 'react';

export type PaymentFlowStage = 'verifying' | 'paid' | 'enrolled';

export interface PaymentSuccessFlowProps {
  stage: PaymentFlowStage;
  courseTitle: string;
  paidTk: number;
  transactionId: string;
  onAdvanceToEnrolled: () => void;
  onStartLearning: () => void;
}

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

export function toBanglaAmount(amountTk: number): string {
  const clean = Math.max(0, Math.round(Number(amountTk) || 0));
  const formatted = clean.toLocaleString('en-IN');
  return formatted.replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] || d);
}

const CONFETTI_COLORS = ['#7c3aed', '#ec4899', '#facc15', '#22c55e', '#38bdf8'] as const;

export const PaymentSuccessFlow: React.FC<PaymentSuccessFlowProps> = ({
  stage,
  courseTitle,
  paidTk,
  transactionId,
  onAdvanceToEnrolled,
  onStartLearning,
}) => {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [stage]);

  const confettiPieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        id: i,
        leftVw: (i * 1.43 + ((i * 17) % 13)) % 100,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        durationSec: 2 + ((i * 37) % 20) / 10,
        delaySec: ((i * 23) % 80) / 100,
      })),
    []
  );

  return (
    <div className="lx-pay-flow-root" role="dialog" aria-modal="true">
      <style>{`
        .lx-pay-flow-root {
          position: fixed;
          inset: 0;
          z-index: 120;
          min-height: 100vh;
          background: #ffffff;
          color: #1b1238;
          overflow-x: hidden;
          overflow-y: auto;
          color-scheme: light;
          font-family: 'Plus Jakarta Sans', 'Hind Siliguri', sans-serif;
        }
        .lx-pay-flow-root * {
          box-sizing: border-box;
        }
        .lx-pf-sec {
          max-width: 420px;
          margin: 0 auto;
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          padding: 32px 22px;
          background: radial-gradient(80% 35% at 50% 0, var(--lx-glow), transparent);
        }
        .lx-pf-sec > * {
          animation: lxPfUp 0.55s cubic-bezier(0.2, 0.9, 0.3, 1) both;
        }
        .lx-pf-sec > :nth-child(2) { animation-delay: 0.5s; }
        .lx-pf-sec > :nth-child(3) { animation-delay: 0.62s; }
        .lx-pf-sec > :nth-child(4) { animation-delay: 0.74s; }
        .lx-pf-sec > :nth-child(5) { animation-delay: 0.86s; }
        .lx-pf-h1 {
          font-size: 25px;
          font-weight: 800;
          margin: 22px 0 0;
          color: #1b1238;
          line-height: 1.3;
        }
        .lx-pf-p {
          color: #706a89;
          font-size: 14px;
          margin: 6px 0 0;
          line-height: 1.7;
          font-weight: 500;
        }
        .lx-pf-load {
          width: 90px;
          height: 90px;
          border-radius: 50%;
          border: 7px solid #efe9fd;
          border-top-color: #7c3aed;
          animation: lxPfSpin 0.8s linear infinite !important;
        }
        .lx-pf-ok {
          position: relative;
          width: 130px;
          height: 130px;
          border-radius: 50%;
          display: grid;
          place-items: center;
          background: linear-gradient(140deg, var(--lx-a), var(--lx-b));
          box-shadow: 0 18px 40px var(--lx-glow);
          animation: lxPfPop 0.7s cubic-bezier(0.2, 1.6, 0.4, 1) both !important;
        }
        .lx-pf-ok::before,
        .lx-pf-ok::after {
          content: "";
          position: absolute;
          inset: 0;
          border-radius: 50%;
          border: 2px solid var(--lx-a);
          animation: lxPfRipple 2s ease-out infinite;
        }
        .lx-pf-ok::after {
          animation-delay: 1s;
        }
        .lx-pf-ok svg {
          width: 66px;
          height: 66px;
          fill: none;
          stroke: #ffffff;
          stroke-width: 2.6;
          stroke-linecap: round;
          stroke-linejoin: round;
        }
        .lx-pf-ok path {
          stroke-dasharray: 44;
          stroke-dashoffset: 44;
          animation: lxPfDraw 0.5s 0.45s ease forwards;
        }
        .lx-pf-card {
          width: 100%;
          margin-top: 24px;
          padding: 8px 20px;
          border-radius: 26px;
          background: #ffffff;
          border: 1px solid #eee9f9;
          box-shadow: 0 16px 36px #3b17801c;
          text-align: left;
        }
        .lx-pf-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          padding: 13px 0;
          font-size: 13px;
          color: #706a89;
          font-weight: 500;
        }
        .lx-pf-row + .lx-pf-row {
          border-top: 1.5px dashed #e6e0f5;
        }
        .lx-pf-row b {
          color: #1b1238;
          text-align: right;
          font-weight: 800;
          word-break: break-word;
        }
        .lx-pf-course {
          width: 100%;
          margin-top: 24px;
          padding: 20px;
          border-radius: 26px;
          background: linear-gradient(135deg, #3b118f, #160633);
          color: #ffffff;
          border: 0;
          box-shadow: 0 16px 36px #3b178029;
          text-align: left;
        }
        .lx-pf-course small {
          display: block;
          color: #cdb6ff;
          letter-spacing: 2px;
          font-size: 11px;
          font-weight: 800;
        }
        .lx-pf-course h2 {
          font-size: 21px;
          font-weight: 800;
          margin: 6px 0 10px;
          color: #ffffff;
          line-height: 1.35;
        }
        .lx-pf-pill {
          display: inline-block;
          font-size: 12px;
          font-weight: 600;
          background: #ffffff22;
          color: #ffffff;
          border-radius: 20px;
          padding: 5px 12px;
          margin: 0 6px 6px 0;
        }
        .lx-pf-btn {
          width: 100%;
          margin-top: 22px;
          height: 58px;
          border: 0;
          border-radius: 20px;
          color: #ffffff;
          font-weight: 800;
          font-size: 16px;
          cursor: pointer;
          background: linear-gradient(100deg, #8b46f6, #4c1bb8);
          box-shadow: 0 12px 26px #7c3aed55;
          transition: transform 0.12s ease;
        }
        .lx-pf-btn:active {
          transform: scale(0.97);
        }
        .lx-pf-cf {
          position: fixed;
          top: -16px;
          width: 8px;
          height: 14px;
          border-radius: 2px;
          pointer-events: none;
          z-index: 130;
          animation: lxPfFall linear forwards;
        }
        @keyframes lxPfUp {
          from { opacity: 0; transform: translateY(26px); }
        }
        @keyframes lxPfSpin {
          to { transform: rotate(1turn); }
        }
        @keyframes lxPfPop {
          from { transform: scale(0); }
        }
        @keyframes lxPfRipple {
          from { transform: scale(1); opacity: 0.6; }
          to { transform: scale(1.7); opacity: 0; }
        }
        @keyframes lxPfDraw {
          to { stroke-dashoffset: 0; }
        }
        @keyframes lxPfFall {
          to { transform: translateY(108vh) rotate(720deg); opacity: 0.6; }
        }
        @media (prefers-reduced-motion: reduce) {
          .lx-pay-flow-root *,
          .lx-pay-flow-root *::before,
          .lx-pay-flow-root *::after {
            animation-duration: 0.01s !important;
            animation-delay: 0s !important;
            animation-iteration-count: 1 !important;
          }
          .lx-pf-cf { display: none; }
        }
      `}</style>

      {stage === 'verifying' && (
        <section
          key="s0"
          className="lx-pf-sec"
          style={{ '--lx-glow': '#8b46f633' } as React.CSSProperties}
        >
          <div className="lx-pf-load" />
          <h1 className="lx-pf-h1">পেমেন্ট যাচাই হচ্ছে</h1>
          <p className="lx-pf-p">অ্যাপ বন্ধ করো না</p>
        </section>
      )}

      {stage === 'paid' && (
        <section
          key="s1"
          className="lx-pf-sec"
          style={
            {
              '--lx-a': '#22c55e',
              '--lx-b': '#059669',
              '--lx-glow': '#22c55e40',
            } as React.CSSProperties
          }
        >
          <div className="lx-pf-ok">
            <svg viewBox="0 0 24 24">
              <path d="M4.5 12.5l5 5L19.5 7" />
            </svg>
          </div>
          <div>
            <h1 className="lx-pf-h1">পেমেন্ট সফল!</h1>
            <p className="lx-pf-p">তোমার পেমেন্ট গ্রহণ করা হয়েছে</p>
          </div>
          <div className="lx-pf-card">
            <div className="lx-pf-row">
              <span>কোর্স</span>
              <b>{courseTitle}</b>
            </div>
            <div className="lx-pf-row">
              <span>পরিমাণ</span>
              <b>৳{toBanglaAmount(paidTk)}</b>
            </div>
            <div className="lx-pf-row">
              <span>Transaction ID</span>
              <b>{transactionId}</b>
            </div>
            <div className="lx-pf-row">
              <span>স্ট্যাটাস</span>
              <b style={{ color: '#059669' }}>● Paid</b>
            </div>
          </div>
          <button type="button" className="lx-pf-btn" onClick={onAdvanceToEnrolled}>
            এগিয়ে যাও →
          </button>
        </section>
      )}

      {stage === 'enrolled' && (
        <>
          {confettiPieces.map((piece) => (
            <i
              key={piece.id}
              className="lx-pf-cf"
              style={{
                left: `${piece.leftVw}vw`,
                background: piece.color,
                animationDuration: `${piece.durationSec}s`,
                animationDelay: `${piece.delaySec}s`,
              }}
            />
          ))}
          <section
            key="s2"
            className="lx-pf-sec"
            style={
              {
                '--lx-a': '#9155f7',
                '--lx-b': '#4c1bb8',
                '--lx-glow': '#8b46f647',
              } as React.CSSProperties
            }
          >
            <div className="lx-pf-ok">
              <svg viewBox="0 0 24 24">
                <path d="M2 9l10-5 10 5-10 5z" />
                <path d="M6 11.5V16c3 2.6 9 2.6 12 0v-4.500" />
              </svg>
            </div>
            <div>
              <h1 className="lx-pf-h1">Enroll সম্পন্ন!</h1>
              <p className="lx-pf-p">অভিনন্দন! কোর্সটি এখন তোমার</p>
            </div>
            <div className="lx-pf-course">
              <small>✓ ENROLLED</small>
              <h2>{courseTitle}</h2>
              <span className="lx-pf-pill">লাইভ ও রেকর্ডেড ক্লাস</span>
              <span className="lx-pf-pill">লেকচার শিট</span>
              <span className="lx-pf-pill">পরীক্ষা</span>
            </div>
            <button type="button" className="lx-pf-btn" onClick={onStartLearning}>
              পড়া শুরু করো →
            </button>
          </section>
        </>
      )}
    </div>
  );
};
