import {
  type GoalRepository,
  MemoryGoalRepository,
  WebStorageGoalRepository,
  getSafeWebLocalStorage,
} from './goalRepository.ts';

/**
 * Selects Web `localStorage` in browser environments and falls back to memory
 * only when Web Storage is genuinely unavailable (e.g., SSR/static rendering).
 */
export function createDefaultGoalRepository(): GoalRepository {
  const localStorageRef = getSafeWebLocalStorage();
  if (!localStorageRef) {
    return new MemoryGoalRepository();
  }
  return new WebStorageGoalRepository(localStorageRef);
}
