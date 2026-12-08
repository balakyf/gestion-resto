import { describe, it, expect } from 'vitest';
import { keyBytes } from './notify';

describe('phone notifications', () => {
  it('turns the server key (base64url, no padding) into the bytes the browser wants', () => {
    expect([...keyBytes('AQID_-8')]).toEqual([1, 2, 3, 255, 239]);
    expect([...keyBytes('AQID')]).toEqual([1, 2, 3]);
  });
});
