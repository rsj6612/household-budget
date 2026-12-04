const STORAGE_KEY = 'dalgeul.ui.font-size.v1';
const clampFontSize = (value: number): number => Math.max(0, Math.min(3, value));
const labelFor = (value: number): string => value === 0 ? '작게 · 최소' : value === 1 ? '기본' : value === 2 ? '크게' : '가장 크게 · 최대';
const assert = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };

assert(clampFontSize(-1) === 0 && labelFor(0).includes('최소'), '최소 단계 처리 오류');
assert(clampFontSize(1) === 1 && labelFor(1) === '기본', '기본 단계 처리 오류');
assert(clampFontSize(3) === 3 && labelFor(3).includes('최대'), '최대 단계 처리 오류');
assert(clampFontSize(4) === 3, '최대보다 큰 설정 제한 오류');

const storage = new Map<string, string>();
const persist = (value: number) => storage.set(STORAGE_KEY, String(value));
const restore = () => clampFontSize(Number(storage.get(STORAGE_KEY) ?? 1));
persist(3);
assert(restore() === 3, '새로고침 후 저장된 단계 복구 오류');
persist(1);
assert(restore() === 1, '초기화 후 기본 단계 저장 오류');
console.log('font size minimum/default/maximum and persistence: ok');
