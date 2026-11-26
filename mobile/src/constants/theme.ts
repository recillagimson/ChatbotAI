/**
 * SpeedSettr colors for the app, light and dark. Same brand as the website
 * (app/globals.css): indigo #6366f1 on deep navy #1e1b4b.
 */
import { useColorScheme } from 'react-native';

export const Colors = {
  light: {
    background: '#F6F6FB',
    card: '#FFFFFF',
    text: '#16143A',
    muted: '#6B6A85',
    border: '#E5E4F0',
    primary: '#6366F1',
    primaryText: '#FFFFFF',
    primarySoft: '#EEF0FF',
    primarySoftText: '#4338CA',
    navy: '#1E1B4B',
    danger: '#E11D48',
    dangerSoft: '#FFE4EA',
    dangerSoftText: '#BE123C',
    success: '#16A34A',
    successSoft: '#DCFCE7',
    successSoftText: '#15803D',
    warningSoft: '#FEF3C7',
    warningSoftText: '#B45309',
    neutralSoft: '#EFEFF5',
    neutralSoftText: '#55546B',
    bubbleLead: '#FFFFFF',
    bubbleLeadText: '#16143A',
    bubbleBot: '#6366F1',
    bubbleBotText: '#FFFFFF',
    bubbleHuman: '#1E1B4B',
    bubbleHumanText: '#FFFFFF',
  },
  dark: {
    background: '#0E0C24',
    card: '#1A1740',
    text: '#F4F3FF',
    muted: '#A3A1C4',
    border: '#2E2A63',
    primary: '#818CF8',
    primaryText: '#0E0C24',
    primarySoft: '#272463',
    primarySoftText: '#C7D2FE',
    navy: '#1E1B4B',
    danger: '#FB7185',
    dangerSoft: '#4A1426',
    dangerSoftText: '#FECDD3',
    success: '#4ADE80',
    successSoft: '#123A24',
    successSoftText: '#BBF7D0',
    warningSoft: '#3D2A08',
    warningSoftText: '#FCD34D',
    neutralSoft: '#26234D',
    neutralSoftText: '#C9C7E3',
    bubbleLead: '#1A1740',
    bubbleLeadText: '#F4F3FF',
    bubbleBot: '#4F46E5',
    bubbleBotText: '#FFFFFF',
    bubbleHuman: '#312E81',
    bubbleHumanText: '#FFFFFF',
  },
} as const;

export type Theme = Record<keyof (typeof Colors)['light'], string>;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? Colors.dark : Colors.light;
}

export const Radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;
