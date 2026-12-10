import type { Rule } from './types.js';
import { alertRule, soldoutRule, carteRule, floorRule, settingsRule, onlineRule } from './basic.js';
import { orderRule } from './order.js';
import { staffRule } from './staff.js';
import { paidRule, shiftRule } from './money.js';
import { moveRule } from '../cash.js';
import { tabPayRule } from '../tabs.js';

export const rules: Rule[] = [orderRule, alertRule, soldoutRule, carteRule, floorRule, settingsRule, onlineRule, staffRule, paidRule, shiftRule, moveRule, tabPayRule];

export function ruleFor(key: string): Rule | undefined {
  return rules.find(r => (r.prefix.endsWith(':') ? key.startsWith(r.prefix) && key.length > r.prefix.length : key === r.prefix));
}

export function addRule(r: Rule): void { rules.push(r); }
