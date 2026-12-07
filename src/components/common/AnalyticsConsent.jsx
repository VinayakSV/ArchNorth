import { useEffect } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Button, Link, Paper, Stack, Typography } from '@mui/material';
import useAnalyticsConsent from '../../hooks/useAnalyticsConsent';
import { loadAnalytics } from '../../lib/analytics';

// Asks once whether visits may be counted. Google Analytics loads only after "Allow";
// "No thanks" sends nothing. The choice is kept in this browser and can be changed on /license.
export default function AnalyticsConsent() {
  const { choice, allow, decline } = useAnalyticsConsent();

  useEffect(() => {
    if (choice === 'granted') loadAnalytics();
  }, [choice]);

  if (choice !== null) return null;

  return (
    <Paper
      role="region"
      aria-labelledby="analytics-consent-title"
      elevation={8}
      sx={{
        position: 'fixed',
        zIndex: (theme) => theme.zIndex.snackbar,
        left: { xs: 8, sm: 'auto' },
        right: { xs: 8, sm: 16 },
        bottom: { xs: 'calc(8px + env(safe-area-inset-bottom, 0px))', sm: 16 },
        maxWidth: { sm: 420 },
        p: 2,
        borderRadius: 3,
        border: '1px solid',
        borderColor: 'divider',
      }}
    >
      <Typography id="analytics-consent-title" variant="subtitle1" component="h2" fontWeight={700}>
        Count your visit?
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
        With your OK, ArchNorth uses Google Analytics to count visits and see which lessons help. It sets cookies and
        sends Google your IP address and browser details. Nothing is sent unless you allow it, and your notes never leave
        this device.{' '}
        <Link component={RouterLink} to="/license">Privacy details</Link>
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 1.5 }}>
        <Button variant="contained" onClick={allow} sx={{ minHeight: 48, flex: 1 }}>Allow</Button>
        <Button variant="outlined" onClick={decline} sx={{ minHeight: 48, flex: 1 }}>No thanks</Button>
      </Stack>
    </Paper>
  );
}
