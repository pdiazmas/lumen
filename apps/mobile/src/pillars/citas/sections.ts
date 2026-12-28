import type { SectionPages } from '@/shell/SectionPager';
import Home from './index';
import ReceivedLikes from './ReceivedLikes';
import Matches from './Matches';
import MyProfile from './MyProfile';

/** Las secciones de este pilar que se deslizan de lado bajo sus pestañas. */
export const sections: SectionPages = {
  '/citas': Home,
  '/citas/likes': ReceivedLikes,
  '/citas/matches': Matches,
  '/citas/mi-perfil': MyProfile,
};
