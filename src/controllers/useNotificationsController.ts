import { useCallback, useEffect, useRef, useState } from 'react';
import { notificationService, type AppNotification } from '@/services/notificationService';

export function useNotificationsController() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const generation = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++generation.current;
    setLoading(true);
    setLoadingMore(false);
    setError(false);
    try {
      const page = await notificationService.list();
      if (requestId !== generation.current) return;
      setItems(page.items);
      setUnread(page.unread);
      setTotal(page.total);
      setNextCursor(page.nextCursor);
      setHasNext(page.hasNext);
    } catch {
      if (requestId === generation.current) setError(true);
    } finally {
      if (requestId === generation.current) setLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!hasNext || !nextCursor || loading || loadingMore) return;
    const requestId = generation.current;
    setLoadingMore(true);
    setError(false);
    try {
      const page = await notificationService.list(nextCursor);
      if (requestId !== generation.current) return;
      setItems((current) => {
        const knownIds = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !knownIds.has(item.id))];
      });
      setUnread(page.unread);
      setTotal(page.total);
      setNextCursor(page.nextCursor);
      setHasNext(page.hasNext);
    } catch {
      if (requestId === generation.current) setError(true);
    } finally {
      if (requestId === generation.current) setLoadingMore(false);
    }
  }, [hasNext, loading, loadingMore, nextCursor]);

  useEffect(() => { void load(); }, [load]);
  const markAllRead = async () => {
    const requestId = ++generation.current;
    setLoading(false);
    setLoadingMore(false);
    try {
      await notificationService.markAllRead();
      if (requestId !== generation.current) {
        void load();
        return;
      }
      const now = new Date().toISOString();
      setUnread(0);
      setItems((current) => current.map((item) => item.read_at ? item : { ...item, read_at: now }));
    } catch {
      if (requestId === generation.current) setError(true);
    }
  };
  return {
    items,
    unread,
    total,
    hasNext,
    loading,
    loadingMore,
    error,
    markAllRead,
    reload: load,
    loadMore,
  };
}
