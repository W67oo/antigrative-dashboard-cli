#!/usr/bin/env node
// agy PreInvocation hook. When the whole prompt is #usage (#u, #用量, ##), it
// shows local usage details and terminates before the model is called, so it
// costs no request or quota. Every other prompt passes through untouched.
import { isUsageTrigger, readStdin, debug, fromCli, colorEnabled } from './common.mjs';

// Independent base foreground color for agy's errorMessage wrapper (37 = white),
// keeping report.mjs / statusline.mjs and terminal default colors untouched.
const HOOK_BASE_COLOR = '37';
const applyHookBaseColor = (text, code = HOOK_BASE_COLOR) => text
  .replace(/\x1b\[1;39m/g, `\x1b[1;${code}m`)
  .replace(/\x1b\[39m/g, `\x1b[${code}m`)
  .replace(/\x1b\[0m/g, `\x1b[0;${code}m`)
  .split('\n')
  .map(line => `\x1b[${code}m${line}\x1b[0m`)
  .join('\n');

const respond = value => process.stdout.write(JSON.stringify(value) + '\n');

let payload = null;
try { payload = await readStdin(8 * 1024 * 1024); } catch (error) { debug(error?.code || 'input'); }
if (!payload || typeof payload !== 'object' || !isUsageTrigger(payload.lastUserInput) || !fromCli(payload)) respond({});
else {
  let text;
  try {
    const { usageText } = await import('./report.mjs');
    const color = colorEnabled();
    text = await usageText({ conversationId: payload.conversationId, transcriptPath: payload.transcriptPath, color });
    if (color) text = applyHookBaseColor(text);
  } catch {
    debug('report');
    text = 'Antigrative Dashboard: usage details unavailable · 用量详情暂不可用';
  }
  respond({ injectSteps: [{ errorMessage: { userMessage: text } }], terminationBehavior: 'terminate' });
}
