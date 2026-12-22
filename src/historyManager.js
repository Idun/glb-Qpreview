/* ============================================================
 * 通用撤销 / 重做历史管理模块（src/historyManager.js）
 * - 纯 JSON 快照存储，不持有 Three.js 节点引用，避免删除资源后内存泄漏
 * - 支持操作合并去重、防重入保护与最大步数上限
 * ==========================================================*/

export function createHistoryManager({
  maxEntries = 50,
  captureSnapshot,
  applySnapshot,
  onChange,
} = {}) {
  const undoStack = [];
  const redoStack = [];
  let applying = false;

  function serializeKey(snap) {
    try {
      return JSON.stringify(snap);
    } catch {
      return '';
    }
  }

  function cloneSnap(snap) {
    if (!snap) return null;
    try {
      return JSON.parse(JSON.stringify(snap));
    } catch {
      return null;
    }
  }

  function emitChange() {
    onChange?.(getState());
  }

  function getState() {
    const lastUndo = undoStack.length ? undoStack[undoStack.length - 1] : null;
    const lastRedo = redoStack.length ? redoStack[redoStack.length - 1] : null;
    return {
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
      undoCount: undoStack.length,
      redoCount: redoStack.length,
      undoLabel: lastUndo?.label || '',
      redoLabel: lastRedo?.label || '',
    };
  }

  function pushTransition(beforeSnap, afterSnap, label = '操作') {
    if (applying) return false;
    const before = cloneSnap(beforeSnap);
    const after = cloneSnap(afterSnap);
    if (!before || !after) return false;
    const bKey = serializeKey(before);
    const aKey = serializeKey(after);
    if (!bKey || !aKey || bKey === aKey) return false;

    undoStack.push({
      label: String(label || '操作'),
      before,
      after,
    });
    if (undoStack.length > maxEntries) {
      undoStack.splice(0, undoStack.length - maxEntries);
    }
    redoStack.length = 0;
    emitChange();
    return true;
  }

  function capture() {
    if (applying) return null;
    return cloneSnap(captureSnapshot?.());
  }

  function record(label, beforeSnap) {
    if (applying || !beforeSnap) return false;
    const afterSnap = captureSnapshot?.();
    return pushTransition(beforeSnap, afterSnap, label);
  }

  async function undo() {
    if (applying || !undoStack.length) return null;
    const entry = undoStack.pop();
    applying = true;
    try {
      await applySnapshot?.(cloneSnap(entry.before), { direction: 'undo', label: entry.label });
      redoStack.push(entry);
      emitChange();
      return entry;
    } catch (err) {
      undoStack.push(entry);
      throw err;
    } finally {
      applying = false;
    }
  }

  async function redo() {
    if (applying || !redoStack.length) return null;
    const entry = redoStack.pop();
    applying = true;
    try {
      await applySnapshot?.(cloneSnap(entry.after), { direction: 'redo', label: entry.label });
      undoStack.push(entry);
      emitChange();
      return entry;
    } catch (err) {
      redoStack.push(entry);
      throw err;
    } finally {
      applying = false;
    }
  }

  function reset() {
    undoStack.length = 0;
    redoStack.length = 0;
    emitChange();
  }

  return {
    capture,
    record,
    pushTransition,
    undo,
    redo,
    reset,
    getState,
    isApplying: () => applying,
  };
}
