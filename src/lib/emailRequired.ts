import { supabase } from './supabase';
import { mapDataError } from './errors';
import { withTimeout } from './async';

/** Bis wann muss die E-Mail nachgetragen werden? null = E-Mail ist vorhanden. */
export async function loadEmailDeadline(): Promise<Date | null> {
  if (!supabase) return null;
  const { data, error } = await withTimeout(supabase.rpc('sy_email_deadline'));
  if (error) throw error;
  return data ? new Date(data as string) : null;
}

export async function addEmail(email: string): Promise<void> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { error } = await withTimeout(supabase.rpc('sy_add_email', { p_email: email }));
  if (error) {
    if (error.message.includes('email_taken')) throw new Error('Diese E-Mail gehört schon zu einem anderen Konto.');
    if (error.message.includes('email_invalid')) throw new Error('Bitte gib eine gültige E-Mail-Adresse ein.');
    if (!error.message.includes('email_exists_already')) {
      throw new Error(mapDataError(error, 'E-Mail konnte nicht gespeichert werden.'));
    }
  }
  // Die neue Adresse in die laufende Anmeldung übernehmen. Klappt es nicht, passiert es später von selbst.
  await supabase.auth.refreshSession().catch(() => undefined);
}
