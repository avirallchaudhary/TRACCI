import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  type GoalRepository,
  MemoryGoalRepository,
  NativeStorageGoalRepository,
} from './goalRepository.ts';

/**
 * Selects the native AsyncStorage repository when available, falling back to memory
 * only if the native module itself is unavailable in the host runtime.
 */
export function createDefaultGoalRepository(): GoalRepository {
  if (
    AsyncStorage &&
    typeof AsyncStorage.getItem === 'function' &&
    typeof AsyncStorage.setItem === 'function' &&
    typeof AsyncStorage.removeItem === 'function'
  ) {
    return new NativeStorageGoalRepository(AsyncStorage);
  }

  return new MemoryGoalRepository();
}
