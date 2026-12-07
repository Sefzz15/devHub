import {Routes} from '@angular/router';
import {AuthGuard} from '../services/auth.guard';
import {LoginComponent} from './components/login/login.component';

export const routes: Routes = [
  {path: '', redirectTo: 'login', pathMatch: 'full'},
  {path: 'login', component: LoginComponent},
  {
    path: 'dashboard',
    canActivate: [AuthGuard],
    loadComponent: () =>
      import('./components/dashboard/dashboard.component').then((m) => m.DashboardComponent),
  },
  {
    path: 'admin',
    canActivate: [AuthGuard],
    loadComponent: () =>
      import('./components/admin/admin.component').then((m) => m.AdminComponent),
  },
  {
    path: 'shop',
    canActivate: [AuthGuard],
    loadComponent: () =>
      import('./components/shop/shop.component').then((m) => m.ShopComponent),
  },
  {
    path: 'order-history',
    canActivate: [AuthGuard],
    loadComponent: () =>
      import('./components/order-history/order-history').then((m) => m.OrderHistoryComponent),
  },
  {
    path: 'spotify',
    canActivate: [AuthGuard],
    loadComponent: () =>
      import('./components/spotify/spotify.component').then((m) => m.SpotifyComponent),
  },
  {
    path: 'rubiks-cube',
    canActivate: [AuthGuard],
    loadComponent: () =>
      import('./components/rubiks-cube/rubiks-cube.component').then((m) => m.RubiksCubeComponent),
  },
  {
    path: 'feedback',
    canActivate: [AuthGuard],
    loadComponent: () =>
      import('./components/feedback/feedback.component').then((m) => m.FeedbackComponent),
  },
  {
    path: 'chat',
    canActivate: [AuthGuard],
    loadComponent: () =>
      import('./components/chat/chat.component').then((m) => m.ChatComponent),
  },
  {
    path: 'cinema',
    canActivate: [AuthGuard],
    loadComponent: () =>
      import('./components/cinema/cinema.component').then((m) => m.CinemaComponent),
  },
];
