'use client';
import { LockKeyhole, LockKeyholeOpen } from 'lucide-react';
import AdminPeopleVisibility from './admin-people-visibility';
import AdminNotificationSettings from './admin-notification-settings';
import HelpPopup from './help-popup';
import NotificationBell from './notification-bell';
import { fetchJson, resetJsonRequests } from './request-json';
import { useSupervisors, SupervisorLabels, SupervisorPrint, SupervisorDialog } from './supervisor-ui';
import { supervisorAt } from './supervisor-types';
import AdminBackups from './admin-backups';
import AdminPlanningTools from './admin-planning-tools';
import AdminNotifications from './admin-notifications';
import ModuleAccessSettings from './module-access-settings';
import { refreshCurrent } from './refresh-current';
import Planning from './planning';
import { useNavigationHistory } from './navigation-history';
import { flushPlanning, planningPending, forgetPlanning } from './planning-client';
import { PullRefresh } from './pull-refresh';
import UserSettings from './user-settings';
import { useAppearanceUser } from './appearance-provider';
import SmoothDisclosure from './smooth-disclosure';
import SaveStatus from './save-status';
import { useSmoothView } from './use-smooth-view';
import { clearPanelCache } from './panel-cache';
import MomentVisibilityButton, { HiddenMomentBadge } from './moment-visibility-button';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RolePreviewBar, PreviewShield, type PreviewRole } from './role-preview';
import SortableList, { persistOrder } from './sortable-list';
import AdminActivity from './admin-activity';
import AdminIUReset from './admin-iu-reset';
import { pdfFileName, outputReport } from './pdf-print';
import ConfirmRemoval from './confirm-removal';
import KPAssessment from './kp-assessment';
import ExamAssessment from './exam-assessment';
import ExamEditor from './exam-editor';
import { createExamStore, flushExam } from './exam-client';
import KPEditor from './kp-editor';
import KPStatusBadges from './kp-status-badges';
import { createKPStore, flushKP } from './kp-client';
import { kpStatusColor, kpStatusLabel, type KPKind, type KPStatusRow } from './kp-types';
import AdminDatabaseStatus, { TestVersionBanner } from './admin-database-status';
import Personnel, { flushFollowupDrafts, createFollowupDraftStore } from './personnel';
import WorkspaceNavigation from './workspace-navigation';
import InstructorPanel from './instructor-panel';
import { panelViews, type ModuleKind, type PanelView } from './panel-types';
import { activateNotes, flushNotes, notesPending, forgetNotes } from './notes-client';
import { personCompleted, type PersonnelStatusPerson } from './followup-status';
import { useStockholmYear } from './use-stockholm-year';
import PersonnelStatusBadges from './personnel-status-badges';
import SessionGuard from './session-guard';
import IUMomentEditor from './iu-moment-editor';
import SimulatorMomentEditor from './simulator-moment-editor';
import type { IUTemplate, IUMoment, IUOperationalCategory, IUSimulatorGroup } from './iu-types';
import { CHEF_CATEGORY_ID } from './iu-types';
type PersonnelPerson = PersonnelStatusPerson;
type InstructorCategory = Category | 'Operativ IU' | 'Simulator IU' | KPKind | 'Examen';
const instructorCategories: InstructorCategory[] = [
  'System E2',
  'System M',
  'Övrigt',
  'Operativ IU',
  'Simulator IU',
  'KP1',
  'KP2',
  'Examen',
];
const studentUnderlag = instructorCategories.filter(c => c !== 'Operativ IU' && c !== 'Simulator IU');
const personalUnderlag = instructorCategories.filter(c => c === 'Operativ IU' || c === 'Simulator IU');
// Operativ IU is shown as Obligatoriska ämnen (the shared base of every staff assessment)
// and Simulator IU as Scenario/Moment.
const categoryLabel = (c: InstructorCategory) =>
  c === 'Operativ IU' ? 'Obligatoriska ämnen' : c === 'Simulator IU' ? 'Scenario/Moment' : c;
import {
  UserRoundPlus,
  UserRoundMinus,
  UserRound,
  BookOpen,
  FolderOpen,
  Users,
  GraduationCap,
  ClipboardCheck,
  MoreHorizontal,
  ArrowLeftRight,
  Search,
  Plus,
  ChevronLeft,
  ChevronDown,
  Check,
  LogOut,
  Trash2,
  Pencil,
  LayoutDashboard,
  KeyRound,
  Printer,
  Download,
  Shield,
} from 'lucide-react';
type Category = 'System E2' | 'System M' | 'Övrigt';
const categories: Category[] = ['System E2', 'System M', 'Övrigt'];
type Item = { hidden?: boolean; id: number; title: string; description: string; category: Category; images?: string[] };
type Student = { id: string; name: string };
type Role = 'Administratör' | 'Instruktör' | 'Handledare' | 'Chef';
type User = {
  allowedModules?: ModuleKind[];
  peopleVisibility?: { students: boolean; personnel: boolean };
  blockedAt?: number | null;
  email: string;
  username?: string | null;
  name: string;
  role: Role;
  accountRole?: Role;
  accountEmail?: string;
  accountName?: string;
  previewUserEmail?: string | null;
  previewRole?: PreviewRole | null;
  deployment?: { context: string; database: 'netlify' | 'custom' | 'none' };
};
type Assessment = { itemId: number; level: string; updatedAt: number; updatedBy: string; updatedByName: string };
type Comment = { id: string; itemId: number; body: string; createdAt: number; authorEmail: string; authorName: string };
export function AssessmentApp() {
  const followupDrafts = useRef(createFollowupDraftStore());
  const kpStore = useRef(createKPStore());
  const examStore = useRef(createExamStore());
  const [adminView, setAdminView] = useState<'general' | 'activity' | 'users' | 'planning' | 'backups'>('general'),
    [userSearch, setUserSearch] = useState(''),
    [removal, setRemoval] = useState<{ studentId: string; name: string; category: Category; itemId?: number } | null>(
      null,
    );
  const [examOpen, setExamOpen] = useState(false),
    [examPrintable, setExamPrintable] = useState(false),
    [examAddSignal, setExamAddSignal] = useState(0),
    [underlagGroup, setUnderlagGroup] = useState<'students' | 'personnel'>('students');
  const [studentPrintRequested, setStudentPrintRequested] = useState<{ id: string; filename: string | null } | null>(
    null,
  );
  useEffect(() => {
    if (!studentPrintRequested) return;
    const frame = requestAnimationFrame(() => {
      if (visibleStudent.current === studentPrintRequested.id)
        outputReport(studentPrintRequested.filename, () => setStudentPrintRequested(null), setMessage);
      else setStudentPrintRequested(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [studentPrintRequested]);
  useEffect(() => {
    const clear = () => setStudentPrintRequested(null);
    window.addEventListener('afterprint', clear);
    return () => window.removeEventListener('afterprint', clear);
  }, []);
  const [kpKind, setKpKind] = useState<KPKind | null>(null),
    [kpStatuses, setKpStatuses] = useState<KPStatusRow[]>([]),
    [kpPrintable, setKpPrintable] = useState(false),
    [kpAddSignal, setKpAddSignal] = useState(0);
  const year = useStockholmYear();
  const [me, setMe] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [login, setLogin] = useState({ username: '', password: '' }),
    [loginError, setLoginError] = useState('');
  useAppearanceUser(me?.previewRole ? null : me?.email || null);
  const [studentDataNeeded, setStudentDataNeeded] = useState(false);
  const supervisors = useSupervisors(
    me && studentDataNeeded && me.peopleVisibility?.students !== false ? me.email + ':' + me.role : '',
  );
  const [supervisorEdit, setSupervisorEdit] = useState<{ student: Student; remove: boolean } | null>(null);
  const [supervisorOverride, setSupervisorOverride] = useState<import('./supervisor-types').SupervisorData | null>(
    null,
  );
  const supervisorData = supervisorOverride || supervisors.data;
  useEffect(() => setSupervisorOverride(null), [supervisors.data]);
  const [allItems, setItems] = useState<Item[]>([]),
    [students, setStudents] = useState<Student[]>([]),
    [selected, setSelected] = useState<Student | null>(null),
    [assessments, setAssessments] = useState<Record<number, Assessment>>({}),
    [comments, setComments] = useState<Comment[]>([]),
    [query, setQuery] = useState(''),
    [expanded, setExpanded] = useState<number | null>(null);
  const visibleStudent = useRef(selected?.id);
  visibleStudent.current = selected?.id;
  const [detailLoaded, setDetailLoaded] = useState(false);
  const allowedPanelModules = me?.allowedModules ?? [];
  const planningAccess = allowedPanelModules.includes('planning');
  const noModules =
    !!me &&
    me.role !== 'Administratör' &&
    !allowedPanelModules.length &&
    me.peopleVisibility?.students === false &&
    (me.role !== 'Instruktör' || me.peopleVisibility?.personnel === false);
  const [hubView, setHubView] = useState<PanelView>('overview');
  const [panelOpen, setPanelOpen] = useState(true),
    [panelView, setPanelView] = useState<'overview' | 'moments'>('overview'),
    [overviewSearch, setOverviewSearch] = useState(''),
    [personnelSearch, setPersonnelSearch] = useState(''),
    [addPersonOpen, setAddPersonOpen] = useState(false),
    [newPersonName, setNewPersonName] = useState(''),
    [newPersonGroup, setNewPersonGroup] = useState<'students' | 'personnel'>('students');
  const [category, setCategory] = useState<Category>('System E2'),
    [momentCategory, setMomentCategory] = useState<Category>('System E2');
  const [viewAccount, setViewAccount] = useState('');
  const [tab, setTab] = useState<'students' | 'instructor' | 'users' | 'personnel' | 'planning' | 'planning'>(
      'instructor',
    ),
    [users, setUsers] = useState<User[]>([]),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => {
    const load = () => void refresh();
    window.addEventListener('module-access-changed', load);
    return () => window.removeEventListener('module-access-changed', load);
  }, []);
  const [studentSearch, setStudentSearch] = useState(''),
    [studentMenu, setStudentMenu] = useState<string | null>(null),
    [editingStudent, setEditingStudent] = useState<Student | null>(null),
    [editStudentName, setEditStudentName] = useState('');
  const [momentForm, setMomentForm] = useState<Item | null | false>(false),
    [momentTitle, setMomentTitle] = useState(''),
    [momentDescription, setMomentDescription] = useState('');
  const [personnel, setPersonnel] = useState<PersonnelPerson[]>([]),
    [selectedPersonnelId, setSelectedPersonnelId] = useState<string | null>(null),
    [iuTemplate, setIuTemplate] = useState<IUTemplate | null>(null),
    [iuMoments, setIuMoments] = useState<IUMoment[]>([]),
    [operationalCategories, setOperationalCategories] = useState<IUOperationalCategory[]>([]),
    [simulatorGroups, setSimulatorGroups] = useState<IUSimulatorGroup[]>([]),
    [instructorCategory, setInstructorCategory] = useState<InstructorCategory>('System E2'),
    [iuAddSignal, setIuAddSignal] = useState(0);
  async function reloadIU() {
    if (me?.peopleVisibility?.personnel === false) return;
    const data = await json('/api/personnel/moments');
    setIuMoments(data.moments);
    setOperationalCategories(data.operationalCategories || []);
    setSimulatorGroups(data.simulatorGroups || []);
    setIuTemplate(data.template);
  }
  async function reloadPersonnel() {
    if (me?.peopleVisibility?.personnel === false) {
      setPersonnel([]);
      return;
    }
    setPersonnel(await json('/api/personnel'));
  }
  function requestStudentPrint(asPdf: boolean) {
    if (!selected) return;
    if (examOpen) {
      window.dispatchEvent(new CustomEvent('print-exam', { detail: { pdf: asPdf } }));
      return;
    }
    if (kpKind) {
      window.dispatchEvent(new CustomEvent('print-kp', { detail: { pdf: asPdf } }));
      return;
    }
    void Promise.all([json('/api/kp/assessments'), supervisors.reload()])
      .then(([list]) => {
        if (visibleStudent.current !== selected.id) return;
        setKpStatuses(list);
        setStudentPrintRequested({
          id: selected.id,
          filename: asPdf ? pdfFileName(selected.name, 'Elevbedömning') : null,
        });
      })
      .catch(e => setMessage(e.message));
  }
  useEffect(() => {
    const refresh = () => {
      void reloadPersonnel().catch(e => setMessage(e.message));
    };
    window.addEventListener('iu-year-reset', refresh);
    return () => window.removeEventListener('iu-year-reset', refresh);
  }, []);
  const [passwordOpen, setPasswordOpen] = useState(false),
    [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' }),
    [passwordError, setPasswordError] = useState('');
  const [userFormOpen, setUserFormOpen] = useState(false),
    [userForm, setUserForm] = useState({ name: '', username: '', password: '', role: 'Handledare' as Role }),
    [editingUser, setEditingUser] = useState(false);
  async function json(url: string, init?: RequestInit) {
    return fetchJson(url, init);
  }
  const payload = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  async function refresh() {
    try {
      setMe(await json('/api/me'));
    } catch {
      setMe(null);
    } finally {
      setReady(true);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    if (
      me &&
      allowedPanelModules.includes('planning') &&
      new URLSearchParams(location.search).get('view') === 'planning'
    ) {
      setTab('planning');
      const url = new URL(location.href);
      url.searchParams.delete('view');
      history.replaceState(history.state, '', url);
    }
  }, [me?.email, allowedPanelModules]);
  useEffect(() => {
    document.title = 'TC Boden';
  }, [me?.role]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      const store = followupDrafts.current;
      if (
        planningPending() ||
        notesPending() ||
        store.pending ||
        store.error ||
        Object.keys(store.jobs).length ||
        kpStore.current.pending ||
        kpStore.current.error ||
        Object.keys(kpStore.current.jobs).length ||
        examStore.current.pending ||
        examStore.current.error ||
        Object.keys(examStore.current.jobs).length
      ) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  useEffect(() => {
    resetJsonRequests();
    clearPanelCache();
    activateNotes(me?.email || '');
    followupDrafts.current = createFollowupDraftStore();
    kpStore.current = createKPStore();
    examStore.current = createExamStore();
    setKpStatuses([]);
    setDrafts({});
  }, [me?.email]);
  useEffect(() => {
    if (!me) {
      setViewAccount('');
      return;
    }
    setViewAccount(me.email + ':' + me.role);
    const backupReturn =
      me.role === 'Administratör' ? new URLSearchParams(location.search).get('backupConnection') : null;
    setTab(
      backupReturn ? 'users' : me.role === 'Administratör' || me.role === 'Instruktör' ? 'instructor' : 'students',
    );
    if (backupReturn) {
      setAdminView('backups');
      setMessage(
        backupReturn === 'connected'
          ? 'GoogleDrive är anslutet. Spara backupinställningarna och skapa en första kopia.'
          : backupReturn === 'cancelled'
            ? 'GoogleDrive-anslutningen avbröts.'
            : 'GoogleDrive kunde inte anslutas. Kontrollera appinställningar och försök igen.',
      );
      const url = new URL(location.href);
      url.searchParams.delete('backupConnection');
      history.replaceState(history.state, '', url);
    }
    setSelected(null);
    setPanelView('overview');
    setPanelOpen(true);
    setAddPersonOpen(false);
  }, [me?.email, me?.role]);
  useEffect(() => {
    if (!me) return;
    if (me.peopleVisibility?.students === false) {
      setStudents([]);
      setKpStatuses([]);
      setSelected(null);
    }
    if (me.peopleVisibility?.personnel === false) {
      setPersonnel([]);
      setSelectedPersonnelId(null);
    }
    if (
      (tab === 'students' && me.peopleVisibility?.students === false) ||
      (tab === 'personnel' && me.peopleVisibility?.personnel === false)
    )
      setTab(
        me.role === 'Administratör' || me.role === 'Instruktör'
          ? 'instructor'
          : planningAccess
            ? 'planning'
            : 'students',
      );
  }, [me?.email, me?.peopleVisibility?.students, me?.peopleVisibility?.personnel, tab, planningAccess]);
  useEffect(() => {
    const refreshVisibility = () => {
      void refresh();
    };
    window.addEventListener('people-visibility-changed', refreshVisibility);
    return () => window.removeEventListener('people-visibility-changed', refreshVisibility);
  }, []);
  useEffect(() => {
    if (me?.role !== 'Administratör') return;
    const open = () => {
      void (async () => {
        try {
          await flushPlanning();
          await flushNotes();
          setTab('users');
          setAdminView('backups');
        } catch (e) {
          setMessage((e as Error).message);
        }
      })();
    };
    window.addEventListener('backup-notice-open', open);
    return () => window.removeEventListener('backup-notice-open', open);
  }, [me?.email, me?.role]);
  useEffect(() => {
    if (!me || !planningAccess) return;
    const open = (event: Event) => {
      const d = (event as CustomEvent).detail;
      if (!d || typeof d.day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(d.day)) return;
      void (async () => {
        try {
          await flushPlanning();
          await flushNotes();
          await flushFollowupDrafts(followupDrafts.current);
          await flushKP(kpStore.current);
          await flushExam(examStore.current);
          const url = new URL(location.href);
          url.searchParams.set('view', 'planning');
          url.searchParams.set('day', d.day);
          url.searchParams.set('column', d.columnId || '');
          if (d.suggestionId) url.searchParams.set('suggestion', d.suggestionId);
          else url.searchParams.delete('suggestion');
          history.replaceState(history.state, '', url);
          setSelected(null);
          setTab('planning');
          window.dispatchEvent(new Event('planning-notice-navigation'));
        } catch (e) {
          setMessage((e as Error).message);
        }
      })();
    };
    window.addEventListener('planning-notice-open', open);
    return () => window.removeEventListener('planning-notice-open', open);
  }, [me?.email, planningAccess]);
  const viewRef = useSmoothView(
    JSON.stringify([tab, selected?.id, category, kpKind, examOpen, panelView, hubView, instructorCategory]),
    { scroll: true },
  );
  const restoringNavigation = useRef(false);

  async function flushNavigation() {
    await flushPlanning();
    await flushNotes();
    await flushFollowupDrafts(followupDrafts.current);
    await flushKP(kpStore.current);
    await flushExam(examStore.current);
    if (Object.values(drafts).some(v => v.trim())) throw Error('Spara eller rensa den oskickade kommentaren först.');
  }
  useNavigationHistory(
    me?.email + ':' + me?.role + ':' + (me?.previewRole || ''),
    !!me && ready && viewAccount === me.email + ':' + me.role,
    {
      tab,
      hubView,
      panelView,
      adminView,
      category,
      kpKind,
      examOpen,
      underlagGroup,
      instructorCategory,
      studentId: selected?.id || null,
      personnelId: selectedPersonnelId,
    },
    value => {
      if (!me) return;
      restoringNavigation.current = true;
      const staff = ['Administratör', 'Instruktör'].includes(me.role);
      const allowedTab =
        value.tab === 'users'
          ? me.role === 'Administratör'
          : value.tab === 'instructor'
            ? staff
            : value.tab === 'planning'
              ? planningAccess
              : value.tab === 'students'
                ? me.peopleVisibility?.students !== false
                : value.tab === 'personnel'
                  ? staff && me.peopleVisibility?.personnel !== false
                  : false;
      if (!allowedTab) {
        setMessage('Du har inte längre behörighet till den här vyn.');
        setTab(staff ? 'instructor' : 'students');
        setSelected(null);
        setSelectedPersonnelId(null);
        requestAnimationFrame(() => {
          restoringNavigation.current = false;
        });
        return;
      }
      setTab(value.tab);
      setHubView(
        value.hubView === 'overview' || allowedPanelModules.includes(value.hubView) ? value.hubView : 'overview',
      );
      setPanelView(value.panelView);
      setAdminView(value.adminView);
      setCategory(value.category);
      setKpKind(value.kpKind);
      setExamOpen(value.examOpen);
      setUnderlagGroup(value.underlagGroup);
      setInstructorCategory(value.instructorCategory);
      setSelected(students.find(v => v.id === value.studentId) || null);
      setSelectedPersonnelId(value.personnelId);
      requestAnimationFrame(() => {
        window.dispatchEvent(new Event('tc-history-restored'));
        restoringNavigation.current = false;
      });
    },
    flushNavigation,
    setMessage,
  );
  const [studentSaveError, setStudentSaveError] = useState('');
  const studentSaveStore = {
    error: studentSaveError || undefined,
    jobs: Object.fromEntries(
      Object.entries(drafts).filter(([key, value]) => {
        try {
          return !!selected && JSON.parse(key)[0] === selected.id && !!value.trim();
        } catch {
          return false;
        }
      }),
    ),
  };
  const items = useMemo(() => allItems.filter(item => !item.hidden), [allItems]);
  useEffect(() => {
    setStudentDataNeeded(false);
  }, [me?.email]);
  useEffect(() => {
    if (!me || viewAccount !== me.email + ':' + me.role) return;
    const studentView =
      tab === 'students' ||
      (tab === 'instructor' &&
        panelView === 'moments' &&
        !['Operativ IU', 'Simulator IU'].includes(instructorCategory));
    if (!studentView || me.peopleVisibility?.students === false) return;
    setStudentDataNeeded(true);
    let live = true;
    void (
      tab === 'students'
        ? json('/api/students').then(a => {
            if (live) setStudents(a);
          })
        : json('/api/moments').then(b => {
            if (live) setItems(b);
          })
    ).catch(e => live && setMessage(e.message));
    return () => {
      live = false;
    };
  }, [
    me?.email,
    me?.role,
    me?.previewRole,
    me?.peopleVisibility?.students,
    tab,
    panelView,
    instructorCategory,
    viewAccount,
  ]);
  useEffect(() => {
    if (
      !me ||
      viewAccount !== me.email + ':' + me.role ||
      !['Administratör', 'Instruktör'].includes(me.role) ||
      me.peopleVisibility?.personnel === false
    )
      return;
    if (
      tab !== 'personnel' &&
      !(tab === 'instructor' && panelView === 'moments' && ['Operativ IU', 'Simulator IU'].includes(instructorCategory))
    )
      return;
    void reloadPersonnel().catch(e => setMessage(e.message));
    void reloadIU().catch(e => setMessage(e.message));
  }, [
    me?.email,
    me?.role,
    me?.previewRole,
    me?.peopleVisibility?.personnel,
    tab,
    panelView,
    instructorCategory,
    year,
    viewAccount,
  ]);
  useEffect(() => {
    if (me?.role === 'Administratör' && tab === 'users' && ['general', 'users'].includes(adminView))
      void json('/api/users')
        .then(setUsers)
        .catch(e => setMessage(e.message));
  }, [me?.email, me?.role, tab, adminView]);
  useEffect(() => {
    if (restoringNavigation.current) return;
    setKpKind(null);
    setKpPrintable(false);
    setExamOpen(false);
    setExamPrintable(false);
  }, [selected?.id, me?.email]);
  useEffect(() => {
    if (
      me &&
      studentDataNeeded &&
      me.peopleVisibility?.students !== false &&
      ['Administratör', 'Instruktör', 'Chef'].includes(me.role)
    )
      json('/api/kp/assessments')
        .then(setKpStatuses)
        .catch(e => setMessage(e.message));
  }, [me, studentDataNeeded]);
  useEffect(() => {
    if (me?.role !== 'Administratör') return;
    const refresh = () => {
      json('/api/kp/assessments')
        .then(setKpStatuses)
        .catch(e => setMessage(e.message));
      reloadPersonnel().catch(e => setMessage(e.message));
    };
    window.addEventListener('assessment-restored', refresh);
    return () => window.removeEventListener('assessment-restored', refresh);
  }, [me?.email, me?.role]);
  function updateKPStatus(row: KPStatusRow) {
    setKpStatuses(list => [...list.filter(s => s.studentId !== row.studentId || s.kind !== row.kind), row]);
  }
  useEffect(() => {
    if (!selected) {
      setDetailLoaded(false);
      return;
    }
    let active = true;
    setDetailLoaded(false);
    setAssessments({});
    setComments([]);
    Promise.all([
      json('/api/assessments?studentId=' + encodeURIComponent(selected.id)),
      json('/api/comments?studentId=' + encodeURIComponent(selected.id)),
      json('/api/moments'),
    ])
      .then(([a, c, m]) => {
        if (!active) return;
        setItems(m);
        setAssessments(Object.fromEntries(a.map((x: Assessment) => [x.itemId, x])));
        setComments(c);
        setDetailLoaded(true);
      })
      .catch(e => {
        if (active) setMessage(e.message);
      });
    return () => {
      active = false;
    };
  }, [selected]);
  const filtered = useMemo(
    () =>
      items.filter(
        x =>
          x.category === category &&
          (x.title + ' ' + x.description).toLocaleLowerCase('sv').includes(query.toLocaleLowerCase('sv')),
      ),
    [items, query, category],
  );
  const counts = {
    green: Object.values(assessments).filter(a => items.some(item => item.id === a.itemId) && a.level === 'Grön')
      .length,
    yellow: Object.values(assessments).filter(a => items.some(item => item.id === a.itemId) && a.level === 'Gul')
      .length,
    red: Object.values(assessments).filter(a => items.some(item => item.id === a.itemId) && a.level === 'Röd').length,
  };
  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setLoginError('');
    try {
      await json('/api/login', payload('POST', login));
      setLogin({ username: '', password: '' });
      await refresh();
    } catch (e) {
      setLoginError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('De nya lösenorden stämmer inte överens');
      return;
    }
    setBusy(true);
    setPasswordError('');
    try {
      await json(
        '/api/password',
        payload('PUT', { currentPassword: passwordForm.currentPassword, newPassword: passwordForm.newPassword }),
      );
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPasswordOpen(false);
      setMessage('Lösenordet har ändrats. Andra inloggade enheter har loggats ut.');
    } catch (e) {
      setPasswordError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    try {
      await flushPlanning();
      await flushNotes();
      await flushFollowupDrafts(followupDrafts.current);
      await flushKP(kpStore.current);
      await flushExam(examStore.current);
    } catch (e) {
      setMessage('Utloggningen avbröts eftersom pågående uppföljning inte kunde sparas. ' + (e as Error).message);
      return;
    }
    await json('/api/logout', { method: 'POST' }).catch(() => {});
    forgetPlanning();
    forgetNotes();
    setMe(null);
    setSelected(null);
  }
  async function saveLevel(itemId: number, level: string) {
    if (!selected) return;
    setStudentSaveError('');
    setBusy(true);
    try {
      const a = assessments[itemId];
      const v = (await json(
        '/api/assessments',
        payload('PUT', { studentId: selected.id, itemId, level: a?.level === level ? '' : level }),
      )) as Assessment;
      if (visibleStudent.current === selected.id) setAssessments(s => ({ ...s, [itemId]: v }));
    } catch (e) {
      setStudentSaveError((e as Error).message);
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function addComment(itemId: number) {
    if (!selected || !drafts[JSON.stringify([selected.id, itemId])]?.trim()) return;
    setStudentSaveError('');
    setBusy(true);
    try {
      const v = (await json(
        '/api/comments',
        payload('POST', { studentId: selected.id, itemId, body: drafts[JSON.stringify([selected.id, itemId])] }),
      )) as Comment;
      if (visibleStudent.current === selected.id) setComments(s => [...s, v]);
      const key = JSON.stringify([selected.id, itemId]),
        submitted = drafts[key];
      setDrafts(s => (s[key] === submitted ? { ...s, [key]: '' } : s));
    } catch (e) {
      setStudentSaveError((e as Error).message);
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function deleteComment(id: string) {
    setBusy(true);
    try {
      await json('/api/comments', payload('DELETE', { id }));
      setComments(s => s.filter(c => c.id !== id));
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function reloadStudents() {
    if (me?.peopleVisibility?.students === false) {
      setStudents([]);
      return [];
    }
    const list = (await json('/api/students')) as Student[];
    setStudents(list);
    return list;
  }
  async function renameStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStudent) return;
    setBusy(true);
    try {
      const v = (await json(
        '/api/students',
        payload('PUT', { id: editingStudent.id, name: editStudentName }),
      )) as Student;
      setStudents(list =>
        list.map(x => (x.id === v.id ? { ...x, name: v.name } : x)).sort((a, b) => a.name.localeCompare(b.name, 'sv')),
      );
      setSelected(x => (x?.id === v.id ? { ...x, name: v.name } : x));
      setEditingStudent(null);
      setMessage('Namnet har ändrats.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function moveStudent(student: Student) {
    setStudentMenu(null);
    if (
      !window.confirm(
        `Flytta ${student.name} till Personal? Tidigare elevbedömningar sparas och finns kvar om personen flyttas tillbaka.`,
      )
    )
      return;
    setBusy(true);
    try {
      await flushKP(kpStore.current);
      await flushExam(examStore.current);
      await json('/api/people/move', payload('POST', { id: student.id, source: 'students' }));
      setStudents(list => list.filter(x => x.id !== student.id));
      if (selected?.id === student.id) setSelected(null);
      await reloadPersonnel();
      setMessage(`${student.name} har flyttats till Personal.`);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function deleteStudent(student: Student) {
    setStudentMenu(null);
    if (
      !window.confirm(
        `Ta bort ${student.name}? Alla bedömningar, kommentarer och eventuella personaluppföljningar för personen raderas permanent.`,
      )
    )
      return;
    setBusy(true);
    try {
      await json('/api/students', payload('DELETE', { id: student.id }));
      setStudents(list => list.filter(x => x.id !== student.id));
      if (selected?.id === student.id) setSelected(null);
      setMessage(`${student.name} har tagits bort.`);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function removeAssessment() {
    if (!removal) return;
    setBusy(true);
    try {
      const result = await json(
        '/api/assessments',
        payload('DELETE', { studentId: removal.studentId, category: removal.category, itemId: removal.itemId }),
      );
      if (visibleStudent.current === removal.studentId) {
        setAssessments(list =>
          Object.fromEntries(Object.entries(list).filter(([id]) => !result.ids.includes(Number(id)))),
        );
        setComments(list => list.filter(c => !result.ids.includes(c.itemId)));
      }
      setRemoval(null);
      setMessage('Bedömningen är borttagen.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function deleteMoment(item: Item) {
    if (
      !window.confirm(
        `Ta bort momentet ”${item.title}”? Alla elevers bedömningar och kommentarer på momentet raderas permanent.`,
      )
    )
      return;
    setBusy(true);
    try {
      await json('/api/moments', payload('DELETE', { id: item.id }));
      setItems(list => list.filter(x => x.id !== item.id));
      setAssessments(current => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
      setComments(list => list.filter(x => x.itemId !== item.id));
      if (expanded === item.id) setExpanded(null);
      setMessage('Momentet har tagits bort.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function openMoment(item?: Item) {
    setMomentForm(item || { id: 0, title: '', description: '', category });
    setMomentTitle(item?.title || '');
    setMomentDescription(item?.description || '');
    setMomentCategory(item?.category || category);
  }
  async function saveMoment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const method = momentForm && momentForm.id ? 'PUT' : 'POST';
      const v = (await json(
        '/api/moments',
        payload(method, {
          id: momentForm && momentForm.id,
          title: momentTitle,
          description: momentDescription,
          category: momentCategory,
        }),
      )) as Item;
      setItems(s => (method === 'POST' ? [...s, v] : s.map(x => (x.id === v.id ? { ...x, ...v } : x))));
      setMomentForm(false);
      setMessage('Momentet är sparat.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function deleteUser(user: User) {
    if (
      !user.username ||
      !window.confirm(
        `Ta bort ${user.name}? Kontot stängs av direkt. Tidigare bedömningar och kommentarer finns kvar med namnet.`,
      )
    )
      return;
    setBusy(true);
    try {
      await json('/api/users', payload('DELETE', { username: user.username }));
      setUsers(list => list.filter(x => x.username !== user.username));
      setMessage(`${user.name} har tagits bort.`);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function openUser(u?: User) {
    setEditingUser(!!u);
    setUserForm({ name: u?.name || '', username: u?.username || '', password: '', role: u?.role || 'Handledare' });
    setUserFormOpen(true);
  }
  async function toggleUserBlock() {
    const target = users.find(u => u.username === userForm.username);
    if (!target) return;
    setBusy(true);
    try {
      const v = await json('/api/users/block', payload('POST', { email: target.email, blocked: !target.blockedAt }));
      setUsers(list => list.map(u => (u.email === target.email ? { ...u, blockedAt: v.blockedAt } : u)));
      setMessage(target.blockedAt ? 'Kontot är upplåst.' : 'Kontot är spärrat.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveUser(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...userForm, ...(editingUser && !userForm.password ? { password: undefined } : {}) };
      const v = (await json('/api/users', payload(editingUser ? 'PUT' : 'POST', body))) as User;
      setUsers(s =>
        [...s.filter(x => x.username !== v.username), v].sort((a, b) => a.name.localeCompare(b.name, 'sv')),
      );
      setUserFormOpen(false);
      setMessage('Användaren är sparad.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!ready) return <div className="signin">Läser in…</div>;
  if (!me)
    return (
      <div className="signin">
        <div className="logo">
          <img src="/logo.png" alt="TC Boden" width={56} height={56} />
        </div>
        <h1>TC Boden</h1>
        <p>Instruktör | Handledare</p>
        <form className="loginform" onSubmit={signIn}>
          <label>
            Användarnamn
            <input
              autoComplete="username"
              value={login.username}
              onChange={e => setLogin(s => ({ ...s, username: e.target.value }))}
              required
            />
          </label>
          <label>
            Lösenord
            <input
              type="password"
              autoComplete="current-password"
              value={login.password}
              onChange={e => setLogin(s => ({ ...s, password: e.target.value }))}
              required
            />
          </label>
          {loginError && (
            <div className="formerror" role="alert">
              {loginError}
            </div>
          )}
          <button className="primary" disabled={busy}>
            Logga in
          </button>
        </form>
      </div>
    );
  const instructor = me.role === 'Administratör' || me.role === 'Instruktör';
  const kpAccess = instructor || me.role === 'Chef';
  const kpEditing = instructorCategory === 'KP1' || instructorCategory === 'KP2';
  const studentOverview = tab === 'students';
  const personalContext = instructor && tab === 'personnel' && !selected;
  const iuKind = instructorCategory === 'Operativ IU' ? 'op' : 'simulator';
  // Operational moments outside Ämnen till chef belong to the Operativ scenario.
  const operativeMoments = iuMoments.filter(
    m => m.kind === 'op' && m.operationalCategoryId !== CHEF_CATEGORY_ID && !m.hidden,
  ).length;
  const iuEditing = instructorCategory === 'Operativ IU' || instructorCategory === 'Simulator IU';
  const addAssessmentMoment = () =>
    instructorCategory === 'Examen'
      ? setExamAddSignal(value => value + 1)
      : kpEditing
        ? setKpAddSignal(value => value + 1)
        : iuEditing
          ? setIuAddSignal(value => value + 1)
          : openMoment();
  async function navigate(destination: typeof tab, moment?: InstructorCategory) {
    if (
      (destination === 'students' && me?.peopleVisibility?.students === false) ||
      (destination === 'personnel' && me?.peopleVisibility?.personnel === false)
    )
      return;
    try {
      await flushPlanning();
      await flushNotes();
    } catch (e) {
      setMessage((e as Error).message);
      return;
    }
    setSelected(null);
    setTab(destination);
    if (destination === 'users') setAdminView('general');
    setSelectedPersonnelId(null);
    setStudentMenu(null);
    setQuery('');
    setExpanded(null);
    if (destination === 'instructor') {
      if (!moment) setHubView('overview');
      setPanelView(moment ? 'moments' : 'overview');
      if (moment) {
        setInstructorCategory(moment);
        setUnderlagGroup(moment === 'Operativ IU' || moment === 'Simulator IU' ? 'personnel' : 'students');
        if (categories.includes(moment as Category)) setCategory(moment as Category);
      }
    }
  }
  async function addPanelPerson(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const person = await json('/api/' + newPersonGroup, payload('POST', { name: newPersonName }));
      setAddPersonOpen(false);
      setNewPersonName('');
      if (newPersonGroup === 'students') {
        await reloadStudents();
        navigate('students');
        setSelected(person);
      } else {
        await reloadPersonnel();
        navigate('personnel');
        setSelectedPersonnelId(person.id);
      }
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function changePreview(userEmail: string | null) {
    if (!me) return;
    setBusy(true);
    try {
      if (!me.previewRole) {
        await flushPlanning();
        await flushNotes();
        await flushFollowupDrafts(followupDrafts.current);
        await flushKP(kpStore.current);
        await flushExam(examStore.current);
      }
      const next = await json('/api/admin/role-preview', payload('POST', { userEmail }));
      forgetPlanning();
      forgetNotes();
      followupDrafts.current = createFollowupDraftStore();
      kpStore.current = createKPStore();
      examStore.current = createExamStore();
      setPasswordOpen(false);
      setUserFormOpen(false);
      setMomentForm(false);
      setAddPersonOpen(false);
      setEditingStudent(null);
      setStudents([]);
      setPersonnel([]);
      setIuTemplate(null);
      setAssessments({});
      setComments([]);
      setItems([]);
      setSelected(null);
      setSelectedPersonnelId(null);
      setHubView('overview');
      setMe(next);
      window.scrollTo(0, 0);
      setMessage('');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const accountDetails = (
    <>
      <div className="avatar">{me.name.slice(0, 1).toUpperCase()}</div>
      <div className="who">
        <strong>{me.name}</strong>
        <small>{me.previewRole ? 'Förhandsvisar ' + me.role : me.role}</small>
      </div>
      <UserSettings
        onPassword={() => {
          setPasswordError('');
          setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
          setPasswordOpen(true);
        }}
      />
      <button onClick={signOut} title="Logga ut" aria-label="Logga ut">
        <LogOut size={18} />
      </button>
    </>
  );
  return (
    <div className="role-workspace">
      <TestVersionBanner deployment={me.deployment} />
      {me.previewRole && (me.accountRole || me.role) === 'Administratör' && (
        <RolePreviewBar
          role={me.previewRole || null}
          name={me.name}
          busy={busy}
          onChange={role => void changePreview(role)}
        />
      )}
      <PreviewShield key={JSON.stringify([me.email, me.previewRole])} active={!!me.previewRole}>
        <div className={'app ' + (noModules ? 'workspace-empty' : '')}>
          <SessionGuard
            onExpired={() => {
              setMe(null);
              setSelected(null);
              setPasswordOpen(false);
              setUserFormOpen(false);
              setMomentForm(false);
              setAddPersonOpen(false);
              setLoginError('Du har blivit utloggad. Logga in igen för att fortsätta.');
            }}
          />
          <WorkspaceNavigation
            account={accountDetails}
            siteName="TC Boden"
            email={me.email}
            role={me.role}
            planning={planningAccess}
            empty={noModules}
          >
            {!noModules && (
              <>
                <nav aria-label="Huvudmeny">
                  {instructor ? (
                    <>
                      <button
                        data-nav-target
                        type="button"
                        className={
                          'navitem ' + (tab === 'instructor' && panelView === 'overview' && !selected ? 'active' : '')
                        }
                        onClick={() => void navigate('instructor')}
                      >
                        <LayoutDashboard size={19} />
                        Instruktörspanel
                      </button>
                      <button
                        data-nav-target
                        type="button"
                        className={
                          'navitem ' + (tab === 'instructor' && panelView === 'moments' && !selected ? 'active' : '')
                        }
                        onClick={() => void navigate('instructor', instructorCategory)}
                      >
                        <FolderOpen size={19} />
                        Bedömningsunderlag
                      </button>
                      {me.peopleVisibility?.students !== false && (
                        <button
                          data-nav-target
                          type="button"
                          className={'navitem ' + (tab === 'students' || selected ? 'active' : '')}
                          onClick={() => void navigate('students')}
                        >
                          <GraduationCap size={19} />
                          Elever
                        </button>
                      )}
                      {me.peopleVisibility?.personnel !== false && (
                        <button
                          data-nav-target
                          type="button"
                          className={'navitem ' + (tab === 'personnel' && !selected ? 'active' : '')}
                          onClick={() => void navigate('personnel')}
                        >
                          <Users size={19} />
                          Personal
                        </button>
                      )}
                      {me.role === 'Administratör' && (
                        <button
                          data-nav-target
                          type="button"
                          className={'navitem ' + (tab === 'users' && !selected ? 'active' : '')}
                          onClick={() => void navigate('users')}
                        >
                          <Shield size={19} />
                          Administratörsverktyg
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      {me.role === 'Chef' && allowedPanelModules.includes('planning') && (
                        <button
                          data-nav-target
                          className={'navitem ' + (tab === 'planning' ? 'active' : '')}
                          onClick={() => void navigate('planning')}
                        >
                          <ClipboardCheck size={19} />
                          Planering
                        </button>
                      )}
                      {me.peopleVisibility?.students !== false && (
                        <button
                          data-nav-target
                          className={'navitem ' + (tab !== 'planning' && !selected ? 'active' : '')}
                          onClick={() => void navigate('students')}
                        >
                          <GraduationCap size={19} />
                          Elever
                        </button>
                      )}
                    </>
                  )}
                </nav>
                <hr className="context-divider" />
                {instructor && tab === 'instructor' && !selected ? (
                  <>
                    <div className="navlabel">
                      {panelView === 'moments' ? 'BEDÖMNINGSUNDERLAG' : 'INSTRUKTÖRSPANEL'}
                    </div>
                    <div className="sidelist">
                      {panelView === 'overview' ? (
                        panelViews
                          .filter(v => v.id === 'overview' || allowedPanelModules.includes(v.id))
                          .map(v => (
                            <button
                              data-nav-target
                              key={v.id}
                              className={'studentnav ' + (hubView === v.id ? 'selected' : '')}
                              onClick={async () => {
                                try {
                                  await flushPlanning();
                                  setHubView(v.id);
                                } catch (e) {
                                  setMessage((e as Error).message);
                                }
                              }}
                            >
                              {v.label}
                            </button>
                          ))
                      ) : (
                        <>
                          {(['students', 'personnel'] as const)
                            .filter(group => me.peopleVisibility?.[group] !== false)
                            .map(group => (
                              <div key={group}>
                                <div className="navgroup">{group === 'students' ? 'Elever' : 'Personal'}</div>
                                {(group === 'students' ? studentUnderlag : personalUnderlag).map(c => (
                                  <button
                                    data-nav-target
                                    key={c}
                                    className={'studentnav ' + (instructorCategory === c ? 'selected' : '')}
                                    onClick={() => void navigate('instructor', c)}
                                  >
                                    {categoryLabel(c)}
                                  </button>
                                ))}
                              </div>
                            ))}
                        </>
                      )}
                    </div>
                  </>
                ) : (tab === 'users' || tab === 'planning') && !selected ? null : (
                  <>
                    <div className="navlabel">{personalContext ? 'PERSONAL' : 'ELEVER'}</div>
                    <div className="sidelist">
                      {personalContext
                        ? personnel.map(person => (
                            <button
                              data-nav-target
                              key={person.id}
                              className={'studentnav ' + (selectedPersonnelId === person.id ? 'selected' : '')}
                              onClick={() => setSelectedPersonnelId(person.id)}
                            >
                              {person.name}
                            </button>
                          ))
                        : students.map(student => (
                            <button
                              data-nav-target
                              key={student.id}
                              className={'studentnav ' + (selected?.id === student.id ? 'selected' : '')}
                              onClick={() => {
                                setSelected(student);
                                setQuery('');
                                setExpanded(null);
                              }}
                            >
                              {student.name}
                            </button>
                          ))}
                      {(personalContext ? !personnel.length : !students.length) && (
                        <span className="sideempty">
                          {personalContext ? 'Ingen personal ännu' : 'Inga elever ännu'}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </WorkspaceNavigation>
          <main className="main">
            <header className="topbar">
              <span>
                TC Boden{' '}
                {!noModules && (
                  <>
                    <span className="sep">/</span>{' '}
                    <strong>
                      {selected?.name ||
                        (studentOverview
                          ? 'Elevöversikt'
                          : tab === 'users'
                            ? 'Administratörsverktyg'
                            : tab === 'planning'
                              ? 'Planering'
                              : tab === 'personnel'
                                ? personnel.find(person => person.id === selectedPersonnelId)?.name || 'Personal'
                                : panelView === 'moments'
                                  ? 'Bedömningsunderlag'
                                  : 'Instruktörspanel')}
                    </strong>
                  </>
                )}
              </span>
              {noModules && <div className="sidebottom empty-account">{accountDetails}</div>}
              {!noModules && (
                <div className="site-header-actions">
                  <span className="topmeta">{selected ? `Bedömningsunderlag · ${items.length} moment` : null}</span>
                  <NotificationBell email={me.email} role={me.role} />
                  <HelpPopup planning={planningAccess} />
                </div>
              )}
            </header>
            {!noModules && (
              <>
                <PullRefresh
                  onRefresh={async () => {
                    if (busy) throw Error('Vänta tills den pågående sparningen är klar.');
                    await flushPlanning();
                    await flushNotes();
                    await flushFollowupDrafts(followupDrafts.current);
                    await flushKP(kpStore.current);
                    await flushExam(examStore.current);
                    if (tab === 'students') {
                      await reloadStudents();
                      if (selected) setItems(await json('/api/moments'));
                    }
                    if (tab === 'personnel') {
                      await reloadIU();
                      await reloadPersonnel();
                    }
                    if (tab === 'instructor' && panelView === 'moments') {
                      if (['Operativ IU', 'Simulator IU'].includes(instructorCategory)) await reloadIU();
                      else setItems(await json('/api/moments'));
                    }
                    if (selected) {
                      const [a, c] = await Promise.all([
                        json('/api/assessments?studentId=' + encodeURIComponent(selected.id)),
                        json('/api/comments?studentId=' + encodeURIComponent(selected.id)),
                      ]);
                      setAssessments(Object.fromEntries(a.map((v: Assessment) => [v.itemId, v])));
                      setComments(c);
                    }
                    await refreshCurrent();
                  }}
                >
                  <div className="content" ref={viewRef}>
                    {((tab === 'students' || !!selected) && me.peopleVisibility?.students === false) ||
                    (tab === 'personnel' && me.peopleVisibility?.personnel === false) ? (
                      <p>Den här delen är dold för ditt konto.</p>
                    ) : tab === 'planning' ? (
                      <Planning user={me} />
                    ) : tab === 'personnel' && instructor && !selected ? (
                      iuTemplate ? (
                        <Personnel
                          onAddPerson={() => {
                            setNewPersonGroup('personnel');
                            setNewPersonName('');
                            setAddPersonOpen(true);
                          }}
                          draftStore={followupDrafts.current}
                          userName={me.name}
                          template={iuTemplate}
                          selectedPersonId={selectedPersonnelId}
                          onSelectedChange={setSelectedPersonnelId}
                          onPeopleChanged={setPersonnel}
                          onStudentsChanged={() => {
                            reloadStudents().catch(e => setMessage(e.message));
                          }}
                        />
                      ) : (
                        <p>Läser in IU-underlaget…</p>
                      )
                    ) : selected ? (
                      <>
                        <button className="back" onClick={() => setSelected(null)}>
                          <ChevronLeft size={17} />{' '}
                          {tab === 'students' ? 'Alla elever' : instructor ? 'Översikt' : 'Alla elever'}
                        </button>
                        <div className="pagehead">
                          <div>
                            <div className="eyebrow">HANDLEDARENS BEDÖMNING</div>
                            <h1>{selected.name}</h1>
                            <p>
                              {me.role === 'Chef'
                                ? 'Öppna ett moment för att se bedömningar och kommentarer.'
                                : 'Välj nivå och öppna ett moment för att se beskrivning och kommentarer.'}
                            </p>
                          </div>
                          <div className="studentactions">
                            {(me.role === 'Chef' || me.role === 'Instruktör' || me.role === 'Administratör') && (
                              <button
                                className="secondary printbutton"
                                type="button"
                                disabled={
                                  examOpen ? !examPrintable : kpKind ? !kpPrintable : !detailLoaded || !items.length
                                }
                                onClick={() => requestStudentPrint(false)}
                              >
                                <Printer size={18} /> Skriv ut
                              </button>
                            )}
                            {(me.role === 'Chef' || me.role === 'Instruktör' || me.role === 'Administratör') && (
                              <button
                                className="secondary printbutton"
                                type="button"
                                disabled={
                                  examOpen ? !examPrintable : kpKind ? !kpPrintable : !detailLoaded || !items.length
                                }
                                onClick={() => requestStudentPrint(true)}
                              >
                                <Download size={18} /> Spara som PDF
                              </button>
                            )}
                            <div className="summary">
                              <strong>
                                {counts.green + counts.yellow + counts.red}
                                <span> / {items.length}</span>
                              </strong>
                              <small>bedömda moment</small>
                            </div>
                          </div>
                        </div>
                        <div className="studentassessmentbar">
                          <div className="statline">
                            <span>
                              <i className="dot green" />
                              Grön <b>{counts.green}</b>
                            </span>
                            <span>
                              <i className="dot yellow" />
                              Gul <b>{counts.yellow}</b>
                            </span>
                            <span>
                              <i className="dot red" />
                              Röd <b>{counts.red}</b>
                            </span>
                          </div>
                          {kpAccess && (
                            <nav className="kpnav" aria-label="Kontrollpunkter">
                              {(['KP1', 'KP2'] as const).map(kind => {
                                const status =
                                  kpStatuses.find(s => s.studentId === selected.id && s.kind === kind)?.status ||
                                  'none';
                                return (
                                  <button
                                    type="button"
                                    key={kind}
                                    aria-pressed={!examOpen && kpKind === kind}
                                    aria-label={kind + ' · ' + kpStatusLabel(status)}
                                    className={!examOpen && kpKind === kind ? 'active' : ''}
                                    onClick={() => {
                                      setExamOpen(false);
                                      setKpKind(kpKind === kind ? null : kind);
                                    }}
                                  >
                                    <i className={'kpstatusdot ' + kpStatusColor(status)} />
                                    {kind}
                                  </button>
                                );
                              })}
                              <button
                                type="button"
                                aria-pressed={examOpen}
                                className={examOpen ? 'active' : ''}
                                onClick={() => {
                                  setKpKind(null);
                                  setExamOpen(!examOpen);
                                }}
                              >
                                Examen
                              </button>
                            </nav>
                          )}
                        </div>
                        <nav className="categorytabs" role="tablist" aria-label="Momentgrupper">
                          {categories.map(c => (
                            <button
                              key={c}
                              type="button"
                              role="tab"
                              aria-selected={!examOpen && !kpKind && category === c}
                              className={!examOpen && !kpKind && category === c ? 'active' : ''}
                              onClick={() => {
                                setExamOpen(false);
                                setKpKind(null);
                                setCategory(c);
                                setQuery('');
                                setExpanded(null);
                              }}
                            >
                              {c} <span>{items.filter(x => x.category === c).length}</span>
                            </button>
                          ))}
                        </nav>
                        {examOpen && kpAccess ? (
                          <ExamAssessment
                            key={selected.id}
                            student={selected}
                            user={me}
                            store={examStore.current}
                            onPrintReady={setExamPrintable}
                          />
                        ) : kpKind && kpAccess ? (
                          <KPAssessment
                            key={selected.id + kpKind}
                            student={selected}
                            kind={kpKind}
                            user={me}
                            store={kpStore.current}
                            onStatus={updateKPStatus}
                            onPrintReady={setKpPrintable}
                          />
                        ) : (
                          <>
                            <div className="search">
                              <Search size={19} />
                              <input
                                placeholder="Sök bland moment och beskrivningar"
                                value={query}
                                onChange={e => setQuery(e.target.value)}
                              />
                            </div>
                            <div className="listhead">
                              <span>
                                MOMENT <small>{filtered.length}</small>
                              </span>
                              <span>NIVÅ</span>
                            </div>
                            {me.role !== 'Chef' && (
                              <SaveStatus store={studentSaveStore} busy={busy} ready={detailLoaded} />
                            )}
                            <div className="items">
                              {filtered.map(item => {
                                const a = assessments[item.id],
                                  logs = comments.filter(c => c.itemId === item.id);
                                return (
                                  <div
                                    className={
                                      'item ' +
                                      (a?.level === 'Grön'
                                        ? 'itemgreen'
                                        : a?.level === 'Gul'
                                          ? 'itemyellow'
                                          : a?.level === 'Röd'
                                            ? 'itemred'
                                            : '')
                                    }
                                    key={item.id}
                                  >
                                    <button
                                      className="itemtitle"
                                      onClick={() => setExpanded(expanded === item.id ? null : item.id)}
                                    >
                                      <span>
                                        <strong>{item.title}</strong>
                                        {logs.length > 0 && (
                                          <em>
                                            {logs.length} {logs.length === 1 ? 'kommentar' : 'kommentarer'}
                                          </em>
                                        )}
                                      </span>
                                      <ChevronDown size={18} className={expanded === item.id ? 'flip' : ''} />
                                    </button>
                                    <div className="levels">
                                      {['Grön', 'Gul', 'Röd'].map(level =>
                                        me.role === 'Chef' ? (
                                          <span
                                            key={level}
                                            className={
                                              'level ' + level.toLowerCase() + (a?.level === level ? ' chosen' : '')
                                            }
                                            aria-label={level + (a?.level === level ? ' vald' : '')}
                                          >
                                            {a?.level === level && <Check size={14} />} {level}
                                          </span>
                                        ) : (
                                          <button
                                            key={level}
                                            disabled={busy}
                                            aria-pressed={a?.level === level}
                                            className={
                                              'level ' + level.toLowerCase() + (a?.level === level ? ' chosen' : '')
                                            }
                                            onClick={() => saveLevel(item.id, level)}
                                          >
                                            {a?.level === level && <Check size={14} />} {level}
                                          </button>
                                        ),
                                      )}
                                    </div>
                                    <SmoothDisclosure className="student-disclosure" open={expanded === item.id}>
                                      <div className="details">
                                        {item.description && <div className="description">{item.description}</div>}
                                        {item.images?.length ? (
                                          <div className="supportimages">
                                            {item.images.map(src => (
                                              <img key={src} src={src} alt={`Illustration till ${item.title}`} />
                                            ))}
                                          </div>
                                        ) : null}
                                        {instructor && (
                                          <div className="moment-detail-actions">
                                            <button className="textaction" onClick={() => openMoment(item)}>
                                              <Pencil size={15} /> Redigera momentets text
                                            </button>
                                            <button
                                              type="button"
                                              className="textaction assessmentdelete"
                                              onClick={() =>
                                                setRemoval({
                                                  studentId: selected.id,
                                                  name: selected.name,
                                                  category,
                                                  itemId: item.id,
                                                })
                                              }
                                            >
                                              <Trash2 size={15} /> Ta bort momentets bedömning
                                            </button>
                                          </div>
                                        )}
                                        <div className="assessmentmeta">
                                          {a?.level ? (
                                            <>
                                              Bedömd <strong>{a.level}</strong> av{' '}
                                              {a.updatedBy === me.email ? me.name : a.updatedByName} ·{' '}
                                              {new Date(a.updatedAt).toLocaleString('sv-SE')}
                                            </>
                                          ) : (
                                            'Ingen nivå vald'
                                          )}
                                          {me.role !== 'Chef' && '. Klicka på vald nivå igen för att avmarkera.'}
                                        </div>
                                        <h3>Kommentarer</h3>
                                        {logs.length ? (
                                          <div className="commentlog">
                                            {logs.map(c => (
                                              <div className="comment" key={c.id}>
                                                <div className="commenthead">
                                                  <strong>{c.authorEmail === me.email ? me.name : c.authorName}</strong>
                                                  <time>{new Date(c.createdAt).toLocaleString('sv-SE')}</time>
                                                  {instructor && (
                                                    <button
                                                      title="Ta bort kommentar"
                                                      aria-label={'Ta bort kommentar av ' + c.authorName}
                                                      disabled={busy}
                                                      onClick={() => deleteComment(c.id)}
                                                    >
                                                      <Trash2 size={16} />
                                                    </button>
                                                  )}
                                                </div>
                                                <p>{c.body}</p>
                                              </div>
                                            ))}
                                          </div>
                                        ) : (
                                          <p className="nocomments">Inga kommentarer ännu.</p>
                                        )}
                                        {me.role !== 'Chef' && (
                                          <>
                                            <label>
                                              Ny kommentar
                                              <textarea
                                                value={drafts[JSON.stringify([selected.id, item.id])] || ''}
                                                onChange={e =>
                                                  setDrafts(s => ({
                                                    ...s,
                                                    [JSON.stringify([selected.id, item.id])]: e.target.value,
                                                  }))
                                                }
                                                placeholder="Skriv en ny kommentar"
                                                maxLength={3000}
                                              />
                                            </label>
                                            <button
                                              className="primary addcomment"
                                              disabled={busy || !drafts[JSON.stringify([selected.id, item.id])]?.trim()}
                                              onClick={() => addComment(item.id)}
                                            >
                                              Lägg till kommentar
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </SmoothDisclosure>
                                  </div>
                                );
                              })}
                              {filtered.length === 0 && (
                                <div className="empty">
                                  {query ? 'Inga moment matchar sökningen.' : `Inga moment under ${category} ännu.`}
                                </div>
                              )}
                            </div>
                          </>
                        )}
                      </>
                    ) : studentOverview ? (
                      <>
                        <div className="pagehead">
                          <div>
                            <h1>Elevöversikt</h1>
                            <p>Välj en elev för att öppna bedömningen.</p>
                          </div>
                          {instructor && (
                            <button
                              className="primary"
                              onClick={() => {
                                setNewPersonGroup('students');
                                setNewPersonName('');
                                setAddPersonOpen(true);
                              }}
                            >
                              <Plus size={17} /> Lägg till person
                            </button>
                          )}
                        </div>
                        <div className="personnelcount">
                          <span className="counticon">
                            <Users size={25} />
                          </span>
                          <strong>{students.length}</strong>
                          <small>elever</small>
                        </div>
                        <div className="personnelsearch">
                          <Search size={19} />
                          <input
                            aria-label="Sök elever"
                            placeholder="Sök elever"
                            value={studentSearch}
                            onChange={e => setStudentSearch(e.target.value)}
                          />
                        </div>
                        {supervisors.error && (
                          <p className="formerror" role="alert">
                            {supervisors.error}
                          </p>
                        )}
                        {me.role === 'Handledare' &&
                          students.some(
                            s =>
                              supervisorAt(supervisorData.events, s.id, supervisors.today).current?.supervisorEmail ===
                              me.email,
                          ) && (
                            <section className="personnelcard personnelroster my-student">
                              <h2>Min elev</h2>
                              {students
                                .filter(
                                  s =>
                                    supervisorAt(supervisorData.events, s.id, supervisors.today).current
                                      ?.supervisorEmail === me.email &&
                                    s.name.toLocaleLowerCase('sv').includes(studentSearch.toLocaleLowerCase('sv')),
                                )
                                .map(s => (
                                  <button
                                    type="button"
                                    key={s.id}
                                    className="personnelopen"
                                    onClick={() => {
                                      setSelected(s);
                                      setQuery('');
                                      setExpanded(null);
                                    }}
                                  >
                                    <span className="studentavatar">{s.name.slice(0, 2).toUpperCase()}</span>
                                    <strong>{s.name}</strong>
                                    {!instructor && <span className="personnelgo">Öppna bedömning ›</span>}
                                  </button>
                                ))}
                            </section>
                          )}
                        <div className="personnelcard personnelroster">
                          <h2>{me.role === 'Handledare' ? 'Övriga elever' : 'Elever'}</h2>
                          {students
                            .filter(s => s.name.toLocaleLowerCase('sv').includes(studentSearch.toLocaleLowerCase('sv')))
                            .filter(
                              s =>
                                me.role !== 'Handledare' ||
                                supervisorAt(supervisorData.events, s.id, supervisors.today).current
                                  ?.supervisorEmail !== me.email,
                            )
                            .map(s => (
                              <div className="personnelrosterrow" key={s.id}>
                                <button
                                  type="button"
                                  aria-label={'Öppna bedömning för ' + s.name}
                                  className={
                                    'personnelopen ' +
                                    (kpAccess ? 'personnelstatusopen studentkpstatusopen' : '') +
                                    (instructor ? ' personnelwithoutgo' : '')
                                  }
                                  onClick={() => {
                                    setSelected(s);
                                    setQuery('');
                                    setExpanded(null);
                                    setStudentMenu(null);
                                  }}
                                >
                                  <span className="studentavatar">{s.name.slice(0, 2).toUpperCase()}</span>
                                  <strong>{s.name}</strong>
                                  {kpAccess && (
                                    <SupervisorLabels
                                      studentId={s.id}
                                      data={supervisorData}
                                      today={supervisors.today}
                                    />
                                  )}
                                  {kpAccess && <KPStatusBadges studentId={s.id} statuses={kpStatuses} />}
                                  {!instructor && <span className="personnelgo">Öppna bedömning ›</span>}
                                </button>
                                {instructor && (
                                  <div className="personnelmenupos">
                                    <button
                                      type="button"
                                      className="personnelmore"
                                      aria-label={'Hantera ' + s.name}
                                      aria-expanded={studentMenu === s.id}
                                      onClick={() => setStudentMenu(studentMenu === s.id ? null : s.id)}
                                    >
                                      <MoreHorizontal size={20} />
                                    </button>
                                    {studentMenu === s.id && (
                                      <div className="personnelmenu">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setStudentMenu(null);
                                            void supervisors
                                              .reload()
                                              .then(() => setSupervisorEdit({ student: s, remove: false }))
                                              .catch(e => setMessage(e.message));
                                          }}
                                        >
                                          {supervisorAt(supervisorData.events, s.id, supervisors.today).current ? (
                                            <>
                                              <span className="supervisor-change-icon" aria-hidden="true">
                                                <UserRound size={16} />
                                                <ArrowLeftRight size={10} />
                                              </span>
                                              Byt handledare
                                            </>
                                          ) : (
                                            <>
                                              <UserRoundPlus size={16} />
                                              Tilldela handledare
                                            </>
                                          )}
                                        </button>
                                        {(supervisorAt(supervisorData.events, s.id, supervisors.today).current ||
                                          supervisorAt(supervisorData.events, s.id, supervisors.today).next) && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setStudentMenu(null);
                                              void supervisors
                                                .reload()
                                                .then(() => setSupervisorEdit({ student: s, remove: true }))
                                                .catch(e => setMessage(e.message));
                                            }}
                                          >
                                            <UserRoundMinus size={16} />
                                            Ta bort handledare
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingStudent(s);
                                            setEditStudentName(s.name);
                                            setStudentMenu(null);
                                          }}
                                        >
                                          <Pencil size={16} /> Redigera namn
                                        </button>
                                        <button type="button" onClick={() => moveStudent(s)}>
                                          <ArrowLeftRight size={16} /> Flytta till Personal
                                        </button>
                                        <button type="button" className="danger" onClick={() => deleteStudent(s)}>
                                          <Trash2 size={16} /> Ta bort elev
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            ))}
                          {!students.length && <div className="empty">Inga elever har lagts till ännu.</div>}
                          {students.length > 0 &&
                            !students.some(s =>
                              s.name.toLocaleLowerCase('sv').includes(studentSearch.toLocaleLowerCase('sv')),
                            ) && <div className="empty">Inga elever matchar sökningen.</div>}
                        </div>
                      </>
                    ) : tab === 'users' && me.role === 'Administratör' ? (
                      <>
                        <div className="pagehead">
                          <div>
                            <h1>Administratörsverktyg</h1>
                            <p>Hantera användare och se vad som har gjorts på sidan.</p>
                          </div>
                        </div>
                        <nav className="categorytabs admin-tool-tabs" role="tablist" aria-label="Administratörsverktyg">
                          {(
                            [
                              { value: 'general', label: 'Allmänt' },
                              { value: 'activity', label: 'Aktivitetslogg' },
                              { value: 'users', label: 'Användare' },
                              { value: 'planning', label: 'Planering' },
                              { value: 'backups', label: 'Säkerhetskopiering' },
                            ] as const
                          ).map(view => (
                            <button
                              type="button"
                              role="tab"
                              key={view.value}
                              aria-selected={adminView === view.value}
                              className={adminView === view.value ? 'active' : ''}
                              onClick={() => setAdminView(view.value)}
                            >
                              {view.label}
                            </button>
                          ))}
                        </nav>
                        {adminView === 'general' ? (
                          <div className="admin-module-grid admin-general-grid">
                            <section className="admin-module">
                              <RolePreviewBar
                                embedded
                                role={null}
                                users={users}
                                busy={busy}
                                onChange={role => void changePreview(role)}
                              />
                            </section>
                            <AdminDatabaseStatus />
                            <AdminIUReset />
                            <ModuleAccessSettings />
                            <AdminPeopleVisibility />
                            <AdminNotifications />
                          </div>
                        ) : adminView === 'activity' ? (
                          <AdminActivity />
                        ) : adminView === 'backups' ? (
                          <AdminBackups />
                        ) : adminView === 'planning' ? (
                          <div className="admin-module-grid admin-planning-grid">
                            <AdminNotificationSettings />
                            <AdminPlanningTools view="mail" />
                            <AdminPlanningTools view="planning-permissions" />
                            <AdminPlanningTools view="planning-log" />
                          </div>
                        ) : (
                          <>
                            <div className="pagehead">
                              <div>
                                <div className="eyebrow">ADMINISTRATION</div>
                                <h2>Användare</h2>
                                <p>Skapa konton och ändra roll eller lösenord.</p>
                              </div>
                              <button className="primary" onClick={() => openUser()}>
                                <Plus size={18} /> Ny användare
                              </button>
                            </div>
                            <div className="search adminusertools">
                              <Search size={18} />
                              <input
                                aria-label="Sök användare"
                                placeholder="Sök användare"
                                value={userSearch}
                                onChange={e => setUserSearch(e.target.value)}
                              />
                            </div>
                            <div className="studentlist">
                              {users
                                .filter(u =>
                                  (u.name + ' ' + (u.username || ''))
                                    .toLocaleLowerCase('sv')
                                    .includes(userSearch.toLocaleLowerCase('sv')),
                                )
                                .map(u => (
                                  <div className="student admin-user-row" key={u.email}>
                                    <span className="studentavatar">{u.name.slice(0, 2).toUpperCase()}</span>
                                    <span>
                                      <strong>{u.name}</strong>
                                      <small>{u.username || 'Administratör'}</small>
                                    </span>
                                    <span className="admin-user-lock">
                                      {u.blockedAt ? <LockKeyhole size={18} aria-label="Kontot spärrat" /> : null}
                                    </span>
                                    <span className="rolebadge">{u.role}</span>
                                    <div className="admin-user-actions">
                                      <button
                                        type="button"
                                        disabled={!u.username || u.email === me.email || busy}
                                        className="editicon"
                                        onClick={() => openUser(u)}
                                        aria-label={'Redigera ' + u.name}
                                      >
                                        <Pencil size={17} />
                                      </button>
                                      <button
                                        type="button"
                                        className="editicon"
                                        onClick={() => deleteUser(u)}
                                        disabled={!u.username || u.role === 'Administratör' || busy}
                                        aria-label={'Ta bort ' + u.name}
                                        title="Ta bort användare"
                                      >
                                        <Trash2 size={17} />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                            </div>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        {panelView === 'overview' ? (
                          <InstructorPanel
                            user={me}
                            view={hubView}
                            onView={setHubView}
                            onPeople={() => {
                              setNewPersonName('');
                              setAddPersonOpen(true);
                            }}
                            onAssessments={() => void navigate('instructor', instructorCategory)}
                          />
                        ) : (
                          <>
                            <div className="pagehead">
                              <div>
                                <div className="eyebrow">BEDÖMNINGSUNDERLAG</div>
                                <h1>Bedömningsunderlag</h1>
                              </div>
                              <button className="primary" onClick={addAssessmentMoment}>
                                <Plus size={18} /> Nytt moment
                              </button>
                            </div>
                            <div className="sectionhead momentshead">
                              <h2>Bedömningsmoment</h2>
                            </div>
                            <nav className="categorytabs" role="tablist" aria-label="Underlagsgrupp">
                              {(['students', 'personnel'] as const)
                                .filter(group => me.peopleVisibility?.[group] !== false)
                                .map(group => (
                                  <button
                                    type="button"
                                    key={group}
                                    role="tab"
                                    aria-selected={underlagGroup === group}
                                    className={underlagGroup === group ? 'active' : ''}
                                    onClick={() => {
                                      setUnderlagGroup(group);
                                      setInstructorCategory(group === 'students' ? 'System E2' : 'Operativ IU');
                                    }}
                                  >
                                    {group === 'students' ? 'Elever' : 'Personal'}
                                  </button>
                                ))}
                            </nav>
                            <div
                              className="categorytabs instructorcategorytabs"
                              role="tablist"
                              aria-label="Momentgrupper"
                            >
                              {(underlagGroup === 'students' ? studentUnderlag : personalUnderlag).map(c => (
                                <button
                                  key={c}
                                  type="button"
                                  role="tab"
                                  aria-selected={instructorCategory === c}
                                  className={instructorCategory === c ? 'active' : ''}
                                  onClick={() => {
                                    setInstructorCategory(c);
                                    if (categories.includes(c as Category)) setCategory(c as Category);
                                    setQuery('');
                                    setExpanded(null);
                                  }}
                                >
                                  {categoryLabel(c)}{' '}
                                  <span>
                                    {c === 'Operativ IU'
                                      ? iuMoments.filter(m => m.kind === 'op').length - operativeMoments
                                      : c === 'Simulator IU'
                                        ? simulatorGroups.length + operativeMoments
                                        : c === 'KP1' || c === 'KP2' || c === 'Examen'
                                          ? ''
                                          : allItems.filter(x => x.category === c).length}
                                  </span>
                                </button>
                              ))}
                            </div>
                            {instructorCategory === 'Examen' ? (
                              <ExamEditor addSignal={examAddSignal} />
                            ) : kpEditing ? (
                              <KPEditor kind={instructorCategory as KPKind} addSignal={kpAddSignal} />
                            ) : instructorCategory === 'Simulator IU' ? (
                              <SimulatorMomentEditor
                                groups={simulatorGroups}
                                scenarios={iuTemplate?.scenarios || []}
                                addSignal={iuAddSignal}
                                onChanged={reloadIU}
                                operative={{
                                  hidden: !!iuTemplate?.operativeHidden,
                                  count: operativeMoments,
                                  editor: (
                                    <IUMomentEditor
                                      scope="operative"
                                      categories={operationalCategories}
                                      kind="op"
                                      moments={iuMoments}
                                      addSignal={iuAddSignal}
                                      onChanged={reloadIU}
                                    />
                                  ),
                                }}
                              />
                            ) : iuEditing ? (
                              <>
                                {iuKind === 'op' && (
                                  <section className="personnelcard mandatorybase">
                                    <h3>Följer med alla bedömningar</h3>
                                    <p>
                                      Överst i varje bedömning av personal: Nyheter och provresultat (System H, System M
                                      och Lokalt, med omprov) och Ämnen till chef nedan. De bedöms en gång per år och
                                      skrivs ut överst i varje protokoll. Övriga operativa moment finns i scenariot
                                      Operativ under Scenario/Moment.
                                    </p>
                                  </section>
                                )}
                                <IUMomentEditor
                                  scope={iuKind === 'op' ? 'chef' : undefined}
                                  categories={operationalCategories}
                                  kind={iuKind}
                                  moments={iuMoments}
                                  addSignal={iuAddSignal}
                                  onChanged={reloadIU}
                                />
                              </>
                            ) : (
                              <>
                                <SortableList
                                  className="studentlist"
                                  items={allItems.filter(item => item.category === instructorCategory)}
                                  disabled={busy}
                                  onReorder={async (ids, before) => {
                                    await persistOrder('student-moments:' + instructorCategory, ids, before);
                                    setItems(await json('/api/moments'));
                                  }}
                                  render={(item, handle) => (
                                    <div className={'student ' + (item.hidden ? 'hiddenmomentrow' : '')} key={item.id}>
                                      {handle}
                                      <span>
                                        <strong>{item.title}</strong>
                                        <HiddenMomentBadge hidden={item.hidden} />
                                        <small>{item.description.slice(0, 110)}</small>
                                      </span>
                                      <div className="momentactions">
                                        <MomentVisibilityButton
                                          area="student"
                                          id={item.id}
                                          title={item.title}
                                          hidden={item.hidden}
                                          disabled={busy}
                                          onChanged={async () => setItems(await json('/api/moments'))}
                                        />
                                        <button
                                          className="editicon"
                                          onClick={() => openMoment(item)}
                                          aria-label={'Redigera ' + item.title}
                                        >
                                          <Pencil size={17} />
                                        </button>
                                        <button
                                          className="editicon deleteicon"
                                          disabled={busy}
                                          onClick={() => deleteMoment(item)}
                                          aria-label={'Ta bort ' + item.title}
                                          title="Ta bort moment"
                                        >
                                          <Trash2 size={17} />
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                />
                                {!allItems.some(item => item.category === instructorCategory) && (
                                  <div className="empty">Inga moment under {instructorCategory} ännu.</div>
                                )}
                              </>
                            )}
                          </>
                        )}
                      </>
                    )}
                    {message && (
                      <div className="toast" role="status" onClick={() => setMessage('')}>
                        {message} <span>×</span>
                      </div>
                    )}
                  </div>
                </PullRefresh>
              </>
            )}
            {selected &&
              !examOpen &&
              !kpKind &&
              detailLoaded &&
              (me.role === 'Chef' || me.role === 'Instruktör' || me.role === 'Administratör') && (
                <article className="printreport">
                  <header className="printhead">
                    <div>
                      <small>TC BODEN · BEDÖMNINGSSTÖD</small>
                      <h1>{selected.name}</h1>
                      <p>Bedömningsunderlag · {new Date().toLocaleDateString('sv-SE')}</p>
                    </div>
                    <div className="printsummary">
                      <span>{items.length} moment</span>
                      <span>
                        Grön {counts.green} · Gul {counts.yellow} · Röd {counts.red}
                      </span>
                    </div>
                  </header>
                  <div className="student-print-summary">
                    <div className="studentprintkpresults">
                      {(['KP1', 'KP2'] as const).map(kind => {
                        const row = kpStatuses.find(s => s.studentId === selected.id && s.kind === kind),
                          status = row?.savedStatus || row?.status || 'none',
                          label =
                            status === 'approved'
                              ? 'Godkänd'
                              : status === 'remark' || status === 'requires_completion'
                                ? 'Komplettering krävs'
                                : status === 'started'
                                  ? 'Ej beslutad'
                                  : 'Ej bedömd';
                        return (
                          <p key={kind}>
                            <strong>{kind}:</strong>{' '}
                            <span
                              className={
                                'followupoutcome ' +
                                (label === 'Godkänd'
                                  ? 'approved'
                                  : label === 'Komplettering krävs'
                                    ? 'requires_completion'
                                    : '')
                              }
                            >
                              {label}
                            </span>
                          </p>
                        );
                      })}
                    </div>
                    <SupervisorPrint studentId={selected.id} data={supervisorData} today={supervisors.today} />
                  </div>
                  {categories.map(c => (
                    <section className="printcategory" key={c}>
                      <h2>{c}</h2>
                      {items.filter(item => item.category === c).length ? (
                        items
                          .filter(item => item.category === c)
                          .map(item => {
                            const a = assessments[item.id],
                              logs = comments.filter(x => x.itemId === item.id);
                            return (
                              <section className="printmoment" key={item.id}>
                                <div className="printmomenthead">
                                  <h3>{item.title}</h3>
                                  <strong className={'printlevel ' + (a?.level || '').toLowerCase()}>
                                    {a?.level || 'Ej bedömd'}
                                  </strong>
                                </div>
                                {a?.level && (
                                  <p className="printmeta">
                                    Bedömd av {a.updatedByName} · {new Date(a.updatedAt).toLocaleString('sv-SE')}
                                  </p>
                                )}
                                {logs.length > 0 && (
                                  <div className="printcomments">
                                    <h4>Kommentarer</h4>
                                    {logs.map(log => (
                                      <div key={log.id} className="printcomment">
                                        <strong>{log.authorName}</strong> ·{' '}
                                        {new Date(log.createdAt).toLocaleString('sv-SE')}
                                        <p>{log.body}</p>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </section>
                            );
                          })
                      ) : (
                        <p className="printempty">Inga moment.</p>
                      )}
                    </section>
                  ))}
                </article>
              )}
          </main>
          {supervisorEdit && (
            <SupervisorDialog
              student={supervisorEdit.student}
              data={supervisorData}
              remove={supervisorEdit.remove}
              onClose={() => setSupervisorEdit(null)}
              onSaved={setSupervisorOverride}
            />
          )}
          <ConfirmRemoval
            open={!!removal}
            busy={busy}
            onCancel={() => setRemoval(null)}
            onConfirm={() => void removeAssessment()}
            message={
              removal
                ? 'Bedömningar och kommentarer för ' +
                  removal.name +
                  ' i ' +
                  (removal.itemId ? items.find(i => i.id === removal.itemId)?.title || 'momentet' : removal.category) +
                  ' tas bort. Underlagen och personen finns kvar.'
                : ''
            }
          />
          {addPersonOpen && (
            <div className="modalback" onClick={() => setAddPersonOpen(false)}>
              <form
                className="modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="panel-add-title"
                onClick={e => e.stopPropagation()}
                onSubmit={addPanelPerson}
              >
                <h2 id="panel-add-title">Lägg till person</h2>
                <label>
                  Personens namn
                  <input
                    autoFocus
                    required
                    maxLength={120}
                    value={newPersonName}
                    onChange={e => setNewPersonName(e.target.value)}
                  />
                </label>
                <label>
                  Grupp
                  <select
                    value={newPersonGroup}
                    onChange={e => setNewPersonGroup(e.target.value as 'students' | 'personnel')}
                  >
                    <option value="students">Elev</option>
                    <option value="personnel">Personal</option>
                  </select>
                </label>
                <div className="modalactions">
                  <button className="cancel-button" type="button" onClick={() => setAddPersonOpen(false)}>
                    Avbryt
                  </button>
                  <button className="primary" disabled={busy}>
                    Spara person
                  </button>
                </div>
              </form>
            </div>
          )}
          {editingStudent && (
            <div className="modalback" onClick={() => setEditingStudent(null)}>
              <form className="modal" onClick={e => e.stopPropagation()} onSubmit={renameStudent}>
                <h2>Redigera namn</h2>
                <label>
                  Elevens namn
                  <input
                    autoFocus
                    value={editStudentName}
                    onChange={e => setEditStudentName(e.target.value)}
                    maxLength={120}
                    required
                  />
                </label>
                <div className="modalactions">
                  <button className="cancel-button" type="button" onClick={() => setEditingStudent(null)}>
                    Avbryt
                  </button>
                  <button className="primary" disabled={busy}>
                    Spara namn
                  </button>
                </div>
              </form>
            </div>
          )}
          {momentForm && (
            <div className="modalback" onClick={() => setMomentForm(false)}>
              <form className="modal momentmodal" onClick={e => e.stopPropagation()} onSubmit={saveMoment}>
                <h2>{momentForm.id ? 'Redigera moment' : 'Nytt moment'}</h2>
                <label>
                  Rubrik
                  <input
                    autoFocus
                    value={momentTitle}
                    onChange={e => setMomentTitle(e.target.value)}
                    maxLength={180}
                    required
                  />
                </label>
                <label>
                  Flik
                  <select value={momentCategory} onChange={e => setMomentCategory(e.target.value as Category)}>
                    {categories.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Beskrivning
                  <textarea
                    value={momentDescription}
                    onChange={e => setMomentDescription(e.target.value)}
                    maxLength={10000}
                    rows={10}
                    placeholder="Komplettera med vad som ska bedömas"
                  />
                </label>
                <div className="modalactions">
                  <button className="cancel-button" type="button" onClick={() => setMomentForm(false)}>
                    Avbryt
                  </button>
                  <button className="primary" disabled={busy}>
                    Spara moment
                  </button>
                </div>
              </form>
            </div>
          )}
          {passwordOpen && (
            <div className="modalback" onClick={() => setPasswordOpen(false)}>
              <form className="modal" onClick={e => e.stopPropagation()} onSubmit={changePassword}>
                <h2>Byt lösenord</h2>
                <label>
                  Nuvarande lösenord
                  <input
                    autoFocus
                    type="password"
                    autoComplete="current-password"
                    value={passwordForm.currentPassword}
                    onChange={e => setPasswordForm(s => ({ ...s, currentPassword: e.target.value }))}
                    required
                  />
                </label>
                <label>
                  Nytt lösenord
                  <input
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={200}
                    value={passwordForm.newPassword}
                    onChange={e => setPasswordForm(s => ({ ...s, newPassword: e.target.value }))}
                    required
                  />
                </label>
                <label>
                  Bekräfta nytt lösenord
                  <input
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={200}
                    value={passwordForm.confirmPassword}
                    onChange={e => setPasswordForm(s => ({ ...s, confirmPassword: e.target.value }))}
                    required
                  />
                </label>
                {passwordError && (
                  <p className="formerror" role="alert">
                    {passwordError}
                  </p>
                )}
                <div className="modalactions">
                  <button className="cancel-button" type="button" onClick={() => setPasswordOpen(false)}>
                    Avbryt
                  </button>
                  <button className="primary" disabled={busy}>
                    Spara lösenord
                  </button>
                </div>
              </form>
            </div>
          )}
          {userFormOpen && (
            <div className="modalback" onClick={() => setUserFormOpen(false)}>
              <form className="modal" onClick={e => e.stopPropagation()} onSubmit={saveUser}>
                <h2>{editingUser ? 'Redigera användare' : 'Ny användare'}</h2>
                <label>
                  Namn
                  <input
                    autoFocus
                    value={userForm.name}
                    onChange={e => setUserForm(s => ({ ...s, name: e.target.value }))}
                    required
                  />
                </label>
                <label>
                  Användarnamn
                  <input
                    autoComplete="off"
                    value={userForm.username}
                    disabled={editingUser}
                    onChange={e => setUserForm(s => ({ ...s, username: e.target.value }))}
                    pattern="[A-Za-z0-9._-]{3,40}"
                    required
                  />
                </label>
                <label>
                  Lösenord
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={userForm.password}
                    minLength={12}
                    required={!editingUser}
                    placeholder={editingUser ? 'Lämna tomt för att behålla lösenordet' : 'Minst 12 tecken'}
                    onChange={e => setUserForm(s => ({ ...s, password: e.target.value }))}
                  />
                </label>
                <label>
                  Roll
                  <select
                    value={userForm.role}
                    onChange={e => setUserForm(s => ({ ...s, role: e.target.value as Role }))}
                  >
                    {userForm.role === 'Administratör' && <option>Administratör</option>}
                    <option>Handledare</option>
                    <option>Instruktör</option>
                    <option>Chef</option>
                  </select>
                </label>
                <div className="modalactions admin-user-form-actions">
                  {editingUser && (
                    <button
                      className="secondary admin-block-action"
                      type="button"
                      disabled={busy}
                      onClick={() => void toggleUserBlock()}
                    >
                      {users.find(u => u.username === userForm.username)?.blockedAt ? (
                        <>
                          <LockKeyholeOpen size={18} />
                          Lås upp
                        </>
                      ) : (
                        <>
                          <LockKeyhole size={18} />
                          Spärra
                        </>
                      )}
                    </button>
                  )}
                  <button className="cancel-button" type="button" onClick={() => setUserFormOpen(false)}>
                    Avbryt
                  </button>
                  <button className="primary" disabled={busy || userForm.role === 'Administratör'}>
                    Spara användare
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </PreviewShield>
    </div>
  );
}
