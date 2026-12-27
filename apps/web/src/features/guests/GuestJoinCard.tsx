import { useState, type FormEvent, type JSX } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Gift, PartyPopper } from 'lucide-react';
import {
  BS_MONTH_NAMES,
  normalizeNepaliMobile,
  type BirthdayCalendar,
  type GuestCheckInResponse,
  type GuestGender,
  type GuestSignupRequest,
  type GuestSignupResponse,
  type PublicGuestInfoResponse,
  type PublicGuestMeResponse,
} from '@nayaro/shared';
import { apiClient, ApiRequestError } from '@/services/apiClient';
import { readStorage, removeStorage, writeStorage } from '@/lib/storage';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Segmented } from '@/components/ui/Tabs';
import { cn } from '@/lib/utils';

const AD_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const GENDERS: readonly { value: GuestGender; label: string }[] = [
  { value: 'FEMALE', label: 'Female' },
  { value: 'MALE', label: 'Male' },
  { value: 'OTHER', label: 'Other' },
  { value: 'UNSAID', label: 'Prefer not to say' },
];

const storageKey = (workspace: string): string => `nayaro.guest.${workspace}`;

/** Approximate current B.S. year: B.S. is 56 years and ~8.5 months ahead. */
function currentBsYear(): number {
  const now = new Date();
  return now.getFullYear() + (now.getMonth() > 3 || (now.getMonth() === 3 && now.getDate() >= 14) ? 57 : 56);
}

/**
 * The guest list card on the table menu. Shown only when the restaurant has
 * turned sign-up on. A guest who joined on this phone is greeted by name and
 * checks in at the table with one tap; everyone else sees the owner's
 * highlight and a short form.
 */
export function GuestJoinCard({ workspace, table }: { workspace: string; table: string | null }): JSX.Element | null {
  const [token, setToken] = useState(() => readStorage(storageKey(workspace)));
  const [formOpen, setFormOpen] = useState(false);
  const [joined, setJoined] = useState<GuestSignupResponse | null>(null);
  const queryClient = useQueryClient();

  const info = useQuery({
    queryKey: ['guest-info', workspace, table],
    queryFn: () =>
      apiClient.getPublic<PublicGuestInfoResponse>(
        `/public/guest?workspace=${encodeURIComponent(workspace)}${table ? `&table=${encodeURIComponent(table)}` : ''}`,
      ),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const me = useQuery({
    queryKey: ['guest-me', workspace, token],
    enabled: token !== null && info.isSuccess,
    queryFn: async () => {
      try {
        return await apiClient.getPublic<PublicGuestMeResponse>(
          `/public/guest/me?workspace=${encodeURIComponent(workspace)}&token=${encodeURIComponent(token ?? '')}`,
        );
      } catch (error: unknown) {
        // The restaurant no longer knows this phone: forget it and offer the form.
        if (error instanceof ApiRequestError && error.status === 404) {
          removeStorage(storageKey(workspace));
          setToken(null);
        }
        throw error;
      }
    },
    retry: false,
    staleTime: Infinity,
  });
  const checkIn = useMutation({
    mutationFn: () =>
      apiClient.postPublic<GuestCheckInResponse>('/public/guest/checkin', { workspace, token, table }),
  });

  if (!info.isSuccess) return null;
  const tableName = info.data.table?.name ?? null;

  if (joined !== null) {
    return (
      <Card>
        <PartyPopper aria-hidden className="text-accent shrink-0" size={22} />
        <div>
          <p className="font-semibold">Thanks {joined.firstName}, you’re on the list! 🎉</p>
          <p className="text-muted mt-0.5 text-[14px]">
            {joined.checkedIn && joined.tableName
              ? `We know you’re at ${joined.tableName}. Show this to our team when you pay.`
              : 'Tell our team your phone number when you pay.'}
          </p>
        </div>
      </Card>
    );
  }

  if (token !== null && me.isSuccess) {
    return (
      <Card>
        <Gift aria-hidden className="text-accent shrink-0" size={22} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Welcome back, {me.data.firstName} 👋</p>
          {checkIn.isSuccess ? (
            <p className="text-ok-fg mt-0.5 flex items-center gap-1 text-[14px] font-medium">
              <Check aria-hidden size={16} /> You’re checked in at {checkIn.data.tableName}.
            </p>
          ) : tableName ? (
            <>
              <p className="text-muted mt-0.5 text-[14px]">Let our team know you’re here, so your visit counts.</p>
              <Button
                className="mt-2"
                loading={checkIn.isPending}
                onClick={() => {
                  checkIn.mutate();
                }}
              >
                I’m at {tableName}
              </Button>
              {checkIn.isError && (
                <p role="alert" className="text-danger mt-1.5 text-[13px]">
                  {checkIn.error instanceof ApiRequestError ? checkIn.error.message : 'Could not check in. Try again.'}
                </p>
              )}
            </>
          ) : (
            <p className="text-muted mt-0.5 text-[14px]">Tell our team your phone number when you pay.</p>
          )}
        </div>
      </Card>
    );
  }
  if (token !== null && me.isPending) return null;

  return (
    <>
      <Card>
        <Gift aria-hidden className="text-accent shrink-0" size={22} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{info.data.bannerTitle}</p>
          {info.data.bannerBody && <p className="text-muted mt-0.5 text-[14px]">{info.data.bannerBody}</p>}
          <Button
            className="mt-2"
            onClick={() => {
              setFormOpen(true);
            }}
          >
            Join the guest list
          </Button>
        </div>
      </Card>
      <JoinForm
        open={formOpen}
        workspace={workspace}
        table={info.data.table ? table : null}
        restaurantName={info.data.restaurantName}
        onClose={() => {
          setFormOpen(false);
        }}
        onJoined={(response) => {
          writeStorage(storageKey(workspace), response.deviceToken);
          setToken(response.deviceToken);
          setJoined(response);
          setFormOpen(false);
          void queryClient.invalidateQueries({ queryKey: ['guest-me', workspace] });
        }}
      />
    </>
  );
}

function Card({ children }: { children: JSX.Element | JSX.Element[] }): JSX.Element {
  return (
    <div className="border-accent/30 bg-accent-soft mt-5 flex items-start gap-3 rounded-card border p-4 text-[15px]">
      {children}
    </div>
  );
}

function JoinForm({
  open,
  workspace,
  table,
  restaurantName,
  onClose,
  onJoined,
}: {
  open: boolean;
  workspace: string;
  table: string | null;
  restaurantName: string;
  onClose: () => void;
  onJoined: (response: GuestSignupResponse) => void;
}): JSX.Element {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [calendar, setCalendar] = useState<BirthdayCalendar>('BS');
  const [celebrates, setCelebrates] = useState<BirthdayCalendar>('BS');
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');
  const [day, setDay] = useState('');
  const [gender, setGender] = useState<GuestGender>('UNSAID');
  const [optIn, setOptIn] = useState(false);
  const [phoneError, setPhoneError] = useState<string | undefined>(undefined);

  const signup = useMutation({
    mutationFn: (body: GuestSignupRequest) => apiClient.postPublic<GuestSignupResponse>('/public/guest/signup', body),
    onSuccess: onJoined,
  });

  const thisYear = calendar === 'BS' ? currentBsYear() : new Date().getFullYear();
  const years = Array.from({ length: 100 }, (_, index) => thisYear - 5 - index);
  const months = calendar === 'BS' ? BS_MONTH_NAMES : AD_MONTHS;
  const days = Array.from({ length: calendar === 'BS' ? 32 : 31 }, (_, index) => index + 1);
  const birthdayStarted = year !== '' || month !== '' || day !== '';
  const birthdayComplete = year !== '' && month !== '' && day !== '';

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (normalizeNepaliMobile(phone) === null) {
      setPhoneError('Enter a Nepali mobile number, e.g. 98XXXXXXXX.');
      return;
    }
    setPhoneError(undefined);
    signup.mutate({
      workspace,
      ...(table ? { table } : {}),
      name: name.trim(),
      phone,
      birthday: birthdayComplete
        ? { calendar, year: Number(year), month: Number(month), day: Number(day) }
        : null,
      celebrates,
      gender,
      marketingOptIn: optIn,
    });
  };

  return (
    <Modal
      open={open}
      title="Join the guest list"
      description={`${restaurantName} will use these details for your visits and birthday treats.`}
      onClose={onClose}
      className="w-[min(480px,94vw)]"
    >
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <Field label="Your name">
          {({ id }) => (
            <Input
              id={id}
              required
              minLength={2}
              maxLength={60}
              autoComplete="name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          )}
        </Field>
        <Field label="Mobile number" {...(phoneError ? { error: phoneError } : {})} hint="We send offers on WhatsApp.">
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              required
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="98XXXXXXXX"
              aria-describedby={describedBy}
              aria-invalid={invalid}
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
              }}
            />
          )}
        </Field>

        <fieldset className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <legend className="text-text-2 text-caption font-semibold">Date of birth (optional)</legend>
            <Segmented
              label="Calendar"
              value={calendar}
              items={[
                { value: 'BS', label: 'B.S.' },
                { value: 'AD', label: 'A.D.' },
              ]}
              onChange={(value) => {
                setCalendar(value);
                setCelebrates(value);
                setYear('');
                setMonth('');
                setDay('');
              }}
            />
          </div>
          <div className="grid grid-cols-[1fr_1.4fr_1fr] gap-2">
            <Select aria-label="Day" value={day} onChange={(event) => setDay(event.target.value)}>
              <option value="">Day</option>
              {days.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
            <Select aria-label="Month" value={month} onChange={(event) => setMonth(event.target.value)}>
              <option value="">Month</option>
              {months.map((label, index) => (
                <option key={label} value={index + 1}>
                  {label}
                </option>
              ))}
            </Select>
            <Select aria-label="Year" value={year} onChange={(event) => setYear(event.target.value)}>
              <option value="">Year</option>
              {years.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </div>
          {birthdayStarted && !birthdayComplete && (
            <p className="text-muted-2 text-caption">Choose the day, month and year, or leave all three empty.</p>
          )}
          {birthdayComplete && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-text-2 text-caption">I celebrate my birthday by</span>
              <Segmented
                label="Celebrate by"
                value={celebrates}
                items={[
                  { value: 'BS', label: 'B.S.' },
                  { value: 'AD', label: 'A.D.' },
                ]}
                onChange={setCelebrates}
              />
            </div>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-text-2 mb-2 text-caption font-semibold">Gender</legend>
          <div className="flex flex-wrap gap-2">
            {GENDERS.map((option) => (
              <label
                key={option.value}
                className={cn(
                  'border-border-3 cursor-pointer rounded-control border px-3 py-2 text-caption font-semibold',
                  gender === option.value && 'border-accent bg-accent-soft text-accent-text',
                )}
              >
                <input
                  type="radio"
                  name="gender"
                  className="sr-only"
                  checked={gender === option.value}
                  onChange={() => {
                    setGender(option.value);
                  }}
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>

        <label className="flex items-start gap-2.5 text-[14px]">
          <input
            type="checkbox"
            className="accent-accent mt-0.5 size-4"
            checked={optIn}
            onChange={(event) => {
              setOptIn(event.target.checked);
            }}
          />
          <span>Send me birthday treats and offers on WhatsApp. I can ask to stop any time.</span>
        </label>

        {signup.isError && (
          <p role="alert" className="text-danger text-[14px]">
            {signup.error instanceof ApiRequestError ? signup.error.message : 'Could not join. Check your connection and try again.'}
          </p>
        )}
        <Button type="submit" size="lg" loading={signup.isPending} disabled={birthdayStarted && !birthdayComplete}>
          Join
        </Button>
      </form>
    </Modal>
  );
}
