/* eslint-disable react/prop-types -- this codebase doesn't use PropTypes */
import { useId, useRef } from 'react';
import { flushSync } from 'react-dom';
import { Box, Tab, Tabs } from '@mui/material';
import useCodeLanguage from '../../hooks/useCodeLanguage';
import { langLabel, pickActiveLang } from '../../lib/codeTabs';
import { CODE_FRAME_SX } from '../../theme/theme';

const TABS_SX = {
  minHeight: 48, bgcolor: 'action.hover', borderBottom: '1px solid', borderColor: 'divider',
  '& .MuiTabs-indicator': { height: 3, bgcolor: 'primary.main' },
};

// Selected = bold, darkest text and an underline, so colour is never the only signal.
const TAB_SX = {
  minHeight: 48, minWidth: 88, px: 2, textTransform: 'none', fontSize: '0.875rem', fontWeight: 600,
  color: 'text.secondary',
  '&.Mui-selected': { color: 'text.primary', fontWeight: 700 },
  '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
};

function scrollParentOf(element) {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if ((overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight) return parent;
  }
  return document.scrollingElement;
}

// One example in several languages. Picking a tab switches every group on the site.
export default function CodeTabs({ blocks, renderCode }) {
  const [preferred, setPreferred] = useCodeLanguage();
  const active = pickActiveLang(blocks.map((block) => block.lang), preferred);
  const { code } = blocks.find((block) => block.lang === active);
  const id = useId();
  const rootRef = useRef(null);

  const handleChange = (_event, lang) => {
    const root = rootRef.current;
    const before = root.getBoundingClientRect().top;
    flushSync(() => setPreferred(lang));
    // Groups above this one may have changed height; keep this one under the reader's finger.
    const shift = root.getBoundingClientRect().top - before;
    if (shift) scrollParentOf(root)?.scrollBy(0, shift);
  };

  return (
    <Box ref={rootRef} sx={CODE_FRAME_SX}>
      <Tabs value={active} onChange={handleChange} aria-label="Code language" variant="scrollable" scrollButtons={false} sx={TABS_SX}>
        {blocks.map(({ lang }) => (
          <Tab key={lang} value={lang} label={langLabel(lang)} id={`${id}-tab-${lang}`} aria-controls={`${id}-panel`} sx={TAB_SX} />
        ))}
      </Tabs>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${active}`} tabIndex={0}>
        {renderCode(active, code)}
      </div>
    </Box>
  );
}
