/** "25 000 ₸" from tiyn, rounded to whole tenge — for texts that go to people and to the AI (exact sums: finance/money.ts `fmtMoney`). */
export const tenge = (tiyn: number) => `${Math.round(Number(tiyn) / 100).toLocaleString('ru-RU')} ₸`;
