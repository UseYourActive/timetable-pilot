import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import EventIcon from '@mui/icons-material/Event';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Stack, TextField, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useState } from 'react';
import type { CalendarLink } from '../api/client';

/** The full address of a calendar; the server gives it relative to itself. */
export function calendarAddress(link: CalendarLink, origin: string = globalThis.location.origin): string {
  return new URL(link.url, origin).toString();
}

/**
 * The subscription address of one calendar, with short steps for Google Calendar, Outlook and
 * Teams. A subscribed calendar follows a newly published timetable when the program refreshes.
 */
export function CalendarLinkPanel({ link }: { link: CalendarLink }) {
  const address = calendarAddress(link);
  const webcal = address.replace(/^https?:/, 'webcal:');
  const [copied, setCopied] = useState<boolean>();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Box component="section" aria-label={`Календар ${link.name}`} sx={{ mt: 1 }}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'center' } }}>
        <TextField
          size="small"
          label={`Адрес на календара: ${link.name}`}
          value={address}
          slotProps={{ input: { readOnly: true } }}
          onFocus={(e) => e.target.select()}
          sx={{ flexGrow: 1 }}
        />
        <Button variant="outlined" startIcon={<ContentCopyIcon />} onClick={() => void copy()}>
          Копирай адреса
        </Button>
        <Button variant="outlined" startIcon={<EventIcon />} href={webcal}>
          Абонирай се
        </Button>
      </Stack>
      {copied === true && (
        <Alert severity="success" sx={{ mt: 1 }}>
          Адресът е копиран.
        </Alert>
      )}
      {copied === false && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          Адресът не можа да бъде копиран. Маркирайте го в полето и го копирайте ръчно.
        </Alert>
      )}
      <Accordion disableGutters sx={{ mt: 1 }}>
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Typography variant="body2">Как да добавя разписа в календара си?</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Typography variant="subtitle2" component="h4">
            Google Calendar
          </Typography>
          <Typography variant="body2" component="ol" sx={{ mt: 0, pl: 3 }}>
            <li>Отворете calendar.google.com на компютър.</li>
            <li>До „Други календари“ натиснете „+“ и изберете „От URL адрес“.</li>
            <li>Поставете адреса и натиснете „Добавяне на календар“.</li>
            <li>Календарът се появява и в приложението на телефона със същия профил.</li>
          </Typography>
          <Typography variant="subtitle2" component="h4">
            Outlook
          </Typography>
          <Typography variant="body2" component="ol" sx={{ mt: 0, pl: 3 }}>
            <li>В Outlook в уеб (outlook.com или Microsoft 365) отворете „Календар“.</li>
            <li>Натиснете „Добавяне на календар“ и изберете „Абониране от уеб“.</li>
            <li>Поставете адреса, дайте име и натиснете „Импортиране“.</li>
            <li>В Outlook за компютър: „Добавяне на календар“ → „От интернет“ и поставете адреса.</li>
          </Typography>
          <Typography variant="subtitle2" component="h4">
            Microsoft Teams
          </Typography>
          <Typography variant="body2" component="ol" sx={{ mt: 0, pl: 3 }}>
            <li>Teams показва календара на Outlook от същия профил на университета.</li>
            <li>Добавете адреса в Outlook в уеб, както е описано по-горе, със същия профил.</li>
            <li>Отворете „Календар“ в Teams; занятията се показват след синхронизиране.</li>
          </Typography>
          <Alert severity="info" sx={{ mt: 1 }}>
            Календарът се обновява сам, когато бъде публикуван нов разпис, но програмите проверяват адреса
            когато решат — понякога едва след няколко часа или до ден. Изтеглянето на файла вместо абонамент
            не се обновява.
          </Alert>
        </AccordionDetails>
      </Accordion>
    </Box>
  );
}
