# Liquidity Magnet Terminal

Dashboard web untuk XAUUSD (Yahoo Finance public chart endpoint) dan BTCUSDT (Binance public REST API), timeframe M5/M15.

## Run
```bash
npm start
```

## Endpoints
- GET /health
- GET /api/market/status
- GET /api/market/XAUUSD/candles?timeframe=5m
- GET /api/market/XAUUSD/analysis?timeframe=5m
- GET /api/market/BTCUSDT/candles?timeframe=15m
- GET /api/market/BTCUSDT/analysis?timeframe=15m

Yahoo Finance chart endpoint is unofficial and does not guarantee real-time delivery. Candle analysis uses completed OHLC bars only. Pivot levels are estimates, not actual order-book liquidity. This web deployment is the Milestone 3 dashboard/data presentation layer; it does not yet claim parity with the complete Milestone 1 engine or TradingView Pine output.
