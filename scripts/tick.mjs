#!/usr/bin/env node
// Runs one daily world tick in Supabase: pay every holder their share of the
// day's rent and charge their share of running costs, add 2% interest on
// negative cash, bankrupt anyone below -GBP 5,000, drift every price a little,
// and record the day.
//
// Run by hand:   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run tick
//                (or put both values in .env; see .env.example)
// Scheduled by:  .github/workflows/tick.yml (once a day, plus manual dispatch)
//
// The service role key is required because run_daily_tick() is not callable by
// normal players. Never commit this key and never expose it in the frontend.

import { existsSync } from 'node:fs';

if (existsSync('.env')) {
  try {
    process.loadEnvFile('.env');
  } catch {
    // Older Node versions or an odd .env file: fall back to the real environment.
  }
}

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

if (!url || !serviceKey) {
  console.log('City tick skipped: Supabase is not configured yet.');
  console.log('Set SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY, then run again.');
  process.exit(0);
}

try {
  const response = await fetch(`${url}/rest/v1/rpc/run_daily_tick`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });

  const text = await response.text();
  if (!response.ok) {
    console.error(`City tick failed (${response.status}): ${text}`);
    process.exit(1);
  }

  let summary = text;
  try {
    summary = JSON.stringify(JSON.parse(text));
  } catch {
    // Not JSON: print the raw text.
  }
  console.log(`City tick done: ${summary}`);
} catch (error) {
  console.error(`City tick failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
