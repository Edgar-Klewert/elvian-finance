import {
  ArrowLeftRight, BarChart3, Building2, CalendarClock, CreditCard, Globe2, Landmark, LayoutDashboard,
  Flag, Receipt, Scale, Settings, TrendingUp, Wallet, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  children?: NavItem[];
}

export const NAVIGATION: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/contas", label: "Contas", icon: Landmark },
  {
    href: "/investimentos",
    label: "Investimentos",
    icon: TrendingUp,
    children: [
      { href: "/investimentos/nacional", label: "Nacional", icon: Flag },
      { href: "/investimentos/internacional", label: "Internacional", icon: Globe2 },
      { href: "/investimentos/corretoras", label: "Corretoras", icon: Building2 },
      { href: "/investimentos/proventos", label: "Proventos", icon: CalendarClock },
    ],
  },
  { href: "/movimentacoes", label: "Movimentações", icon: ArrowLeftRight },
  { href: "/receitas-despesas", label: "Receitas e despesas", icon: Receipt },
  { href: "/cartoes", label: "Cartões", icon: CreditCard },
  { href: "/dividas", label: "Dívidas", icon: Scale },
  { href: "/patrimonio", label: "Patrimônio", icon: Wallet },
  { href: "/relatorios", label: "Relatórios", icon: BarChart3 },
  { href: "/configuracoes", label: "Configurações", icon: Settings },
];
