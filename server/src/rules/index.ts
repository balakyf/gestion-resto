import type { Rule } from './types.js';
import { alertRule, soldoutRule, carteRule, floorRule, settingsRule } from './basic.js';
import { orderRule } from './order.js';

export const rules: Rule[] = [orderRule, alertRule, soldoutRule, carteRule, floorRule, settingsRule];

export function ruleFor(key: string): Rule | undefined {
  return rules.find(r => (r.prefix.endsWith(':') ? key.startsWith(r.prefix) && key.length > r.prefix.length : key === r.prefix));
}

export function addRule(r: Rule): void { rules.push(r); }
