import { sections } from '@/pillars/citas/sections';
import { sectionRoute } from '@/shell/SectionPager';

export default sectionRoute(sections, '/citas/matches', { swipe: false });
