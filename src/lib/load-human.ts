import type Human from '@vladmandic/human';

type HumanConstructor = typeof Human;

export async function loadHumanConstructor(): Promise<HumanConstructor> {
  const mod = await import('@vladmandic/human');
  return (mod.default ?? mod.Human) as HumanConstructor;
}
