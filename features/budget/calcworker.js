// 수량 계산을 화면과 따로 돌리는 작업자(Web Worker). 계산이 길어도 화면이 멈추지 않는다.
import { solve } from './calc.js';
self.onmessage = (e) => { self.postMessage(solve(e.data)); };
