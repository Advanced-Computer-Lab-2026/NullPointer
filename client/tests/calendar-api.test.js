import { afterEach, describe, expect, it, vi } from 'vitest';
import http from '../src/api/http';
import {
  connectCalendar,
  disconnectCalendar,
  getCalendarAuthUrl,
  getCalendarStatus,
  syncCalendar,
} from '../src/api/calendar';

// REQ-116: the calendar API calls the right endpoints and returns the `data` of the reply.
const reply = (data) => ({ data: { success: true, data } });

afterEach(() => vi.restoreAllMocks());

describe('calendar api (REQ-116)', () => {
  it('reads the status', async () => {
    const spy = vi.spyOn(http, 'get').mockResolvedValue(reply({ timezone: 'Africa/Cairo' }));
    expect(await getCalendarStatus()).toEqual({ timezone: 'Africa/Cairo' });
    expect(spy).toHaveBeenCalledWith('/calendar');
  });

  it('gets the Google sign-in link', async () => {
    const spy = vi.spyOn(http, 'get').mockResolvedValue(reply({ url: 'https://accounts.google.com/x' }));
    expect(await getCalendarAuthUrl()).toEqual({ url: 'https://accounts.google.com/x' });
    expect(spy).toHaveBeenCalledWith('/calendar/google/auth-url');
  });

  it('sends only the code and the state when connecting', async () => {
    const spy = vi.spyOn(http, 'post').mockResolvedValue(reply({ status: 'connected' }));
    expect(await connectCalendar('google', { code: 'c', state: 's', scope: 'extra' })).toEqual({ status: 'connected' });
    expect(spy).toHaveBeenCalledWith('/calendar/google/connect', { code: 'c', state: 's' });
  });

  it('syncs and disconnects', async () => {
    const post = vi.spyOn(http, 'post').mockResolvedValue(reply({ created: 2 }));
    const del = vi.spyOn(http, 'delete').mockResolvedValue(reply({ removedEvents: 2 }));
    expect(await syncCalendar()).toEqual({ created: 2 });
    expect(post).toHaveBeenCalledWith('/calendar/google/sync');
    expect(await disconnectCalendar()).toEqual({ removedEvents: 2 });
    expect(del).toHaveBeenCalledWith('/calendar/google');
  });
});
