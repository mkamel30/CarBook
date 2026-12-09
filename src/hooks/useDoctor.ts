'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from '@/i18n/context';
import { readEnvelope } from '@/hooks/apiEnvelope';
import { pushToast } from '@/components/ui/Toast';

export interface UseDoctorOptions {
  selectedVehicle: any | null;
  lang: string;
}

/** One consultation on screen: the question plus the answer as it arrives. */
export interface DoctorConversation {
  id: number;
  query: string;
  advice: string;
  /** `server_ai` | `user_ai` | `expert_rule_engine`; empty while still answering. */
  source: string;
  streaming: boolean;
  retrying: boolean;
  truncated: boolean;
}

interface DoctorEvent {
  type: string;
  state?: string;
  text?: string;
  source?: string;
  truncated?: boolean;
  message?: string;
}

/**
 * Server-Sent Events reader for `/api/ai/doctor`.
 *
 * Frames are separated by a blank line and may be split across network chunks —
 * and a multi-word fragment can itself be cut in the middle of a UTF-8 sequence,
 * which `TextDecoder({ stream: true })` reassembles. Anything unparseable is
 * skipped: a dropped frame only costs a word, while throwing here would throw
 * away the answer the user is watching.
 */
async function* readDoctorEvents(res: Response): AsyncGenerator<DoctorEvent> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');
      for (const line of frame.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        try {
          yield JSON.parse(payload) as DoctorEvent;
        } catch {
          /* not JSON — ignore this frame */
        }
      }
    }
  }
}

/** The AI car-doctor domain (A5): query box, history, streaming ask handler. */
export function useDoctor({ selectedVehicle, lang }: UseDoctorOptions) {
  const { t } = useTranslation();
  const [doctorQuery, setDoctorQuery] = useState('');
  const [doctorLoading, setDoctorLoading] = useState(false);
  const [doctorSeconds, setDoctorSeconds] = useState(0);
  const [doctorHistory, setDoctorHistory] = useState<DoctorConversation[]>([]);

  // Keyed on the id alone, so a different car drops the previous one's
  // consultations while a save that only bumps the odometer does not.
  const vehicleId = selectedVehicle?.id;
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  useEffect(() => {
    setDoctorHistory([]);
  }, [vehicleId]);

  // A consultation nobody is reading must not keep its provider connection open.
  useEffect(() => () => abortRef.current?.abort(), []);

  const stopDoctor = useCallback(() => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    abortRef.current = null;
    setDoctorLoading(false);
    setDoctorHistory((prev) => {
      const head = prev[0];
      // Text already on screen stays as a partial answer; an empty bubble is
      // simply withdrawn, because there is nothing to show for it.
      if (head?.streaming && !head.advice) return prev.slice(1);
      return prev.map((it) => (it.streaming ? { ...it, streaming: false, truncated: !!it.advice } : it));
    });
  }, []);

  const handleAskDoctor = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle || !doctorQuery.trim() || doctorLoading) return;
    const queryText = doctorQuery.trim();
    const id = ++seqRef.current;
    const patch = (fn: (entry: DoctorConversation) => DoctorConversation) =>
      setDoctorHistory((prev) => prev.map((it) => (it.id === id ? fn(it) : it)));

    setDoctorLoading(true);
    setDoctorSeconds(0);
    setDoctorHistory((prev) => [
      { id, query: queryText, advice: '', source: '', streaming: true, retrying: false, truncated: false },
      ...prev,
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    const ticker = setInterval(() => setDoctorSeconds((s) => s + 1), 1000);
    try {
      const res = await fetch('/api/ai/doctor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ vehicleId: selectedVehicle.id, query: queryText, lang }),
        signal: controller.signal,
      });

      const isStream = (res.headers.get('content-type') || '').includes('text/event-stream');
      if (!isStream || !res.body) {
        // Either an auth/validation/rate-limit JSON error, or a server deployed
        // before streaming existed. Both answer the classic envelope, so the
        // answer still arrives — it just does not type onto the screen.
        const data = await readEnvelope(res);
        if (!data.success) throw new Error(data.error);
        patch((it) => ({
          ...it,
          advice: data.data?.advice || '',
          source: data.meta?.source || '',
          streaming: false,
        }));
        setDoctorQuery('');
        return;
      }

      for await (const ev of readDoctorEvents(res)) {
        if (ev.type === 'status') {
          patch((it) => ({ ...it, retrying: ev.state === 'retrying' }));
        } else if (ev.type === 'delta') {
          patch((it) => ({ ...it, advice: it.advice + (ev.text || '') }));
        } else if (ev.type === 'done') {
          patch((it) => ({ ...it, source: ev.source || '', truncated: !!ev.truncated, streaming: false }));
        } else if (ev.type === 'error') {
          throw new Error(ev.message || t('err_request_failed'));
        }
      }
      // The stream closed without a `done` frame (server restart, proxy cut):
      // show what arrived rather than leaving a bubble that never finishes.
      patch((it) => (it.streaming ? { ...it, streaming: false, truncated: true } : it));
      setDoctorQuery('');
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        // `stopDoctor` already settled the entry; the abort merely unwinds the reader.
        return;
      }
      setDoctorHistory((prev) => prev.filter((it) => it.id !== id || !!it.advice));
      pushToast(err?.message || t('err_request_failed'), 'error');
    } finally {
      clearInterval(ticker);
      if (abortRef.current === controller) abortRef.current = null;
      setDoctorLoading(false);
      setDoctorSeconds(0);
    }
  }, [selectedVehicle, doctorQuery, doctorLoading, lang, t]);

  return {
    doctorQuery,
    setDoctorQuery,
    doctorLoading,
    doctorSeconds,
    doctorHistory,
    handleAskDoctor,
    stopDoctor,
  };
}
