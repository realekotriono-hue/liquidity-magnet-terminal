export const DEFAULT_CONFIG = Object.freeze({
    pivotLen: 10, atrLen: 14, atrMult: 0.35, minTouches: 2, touchTolerance: 0.50,
    minDistATR: 1.0, maxLevels: 15, extendBars: 200, showSR: true, ltf: "1",
    absMult: 1.5, volLen: 20, showScore: true, showTable: true, strongLvl: 65,
    mediumLvl: 45, bounceATR: 1.0, evalBars: 20, showPools: true, poolTol: 0.15,
    minGapATR: 0.5, maxLiqATR: 8.0, tpBuf: 0.10, useHTF: true, useRound: true,
    roundStep: 0, hmCnt: 3, entryMode: "Breakout + Retest", minHits: 3,
    minBreakScore: 60, minRR: 1.5, slATR: 0.25, maxExtATR: 1.0,
    retestWindow: 30, accountSz: 1000, riskPct: 1.0, contractMultiplier: 1,
    useProxyDelta: true
});
export function mergeConfig(overrides = {}) {
    const config = { ...DEFAULT_CONFIG, ...overrides };
    if (config.pivotLen < 3 || config.pivotLen > 30) throw new Error("pivotLen must be 3..30");
    if (config.atrLen < 1 || config.volLen < 5) throw new Error("Invalid ATR/volume length");
    if (config.minTouches < 1 || config.maxLevels < 1) throw new Error("Invalid zone limits");
    if (config.minRR < 1 || config.riskPct <= 0 || config.accountSz <= 0) throw new Error("Invalid risk configuration");
    return config;
}