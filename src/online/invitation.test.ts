import { expect, it } from 'vitest';
import { invitationTo } from './invitation';

const from = (page: string, origins: string[] = ['http://192.168.1.5:3000']) => invitationTo('K7PQM', new URL(page), origins);

it('sends the network address when the page itself was opened on this computer', () => {
  for (const own of ['http://localhost:3000/#/lobby', 'http://127.0.0.1:3000/', 'http://[::1]:3000/']) {
    expect(from(own)).toEqual({ url: 'http://192.168.1.5:3000/#/join/K7PQM', nearby: true });
  }
  expect(from('http://localhost:5173/', [])).toBeNull();
});
it('keeps the address the page was opened with, and knows which ones only work nearby', () => {
  expect(from('http://10.0.0.7:3000/')).toEqual({ url: 'http://10.0.0.7:3000/#/join/K7PQM', nearby: true });
  expect(from('http://172.20.1.1/')?.nearby).toBe(true);
  expect(from('https://battle.example.com/#/lobby')).toEqual({ url: 'https://battle.example.com/#/join/K7PQM', nearby: false });
  expect(from('http://172.40.1.1/')?.nearby).toBe(false);
});
