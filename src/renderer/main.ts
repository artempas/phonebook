import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withHashLocation, type Routes } from '@angular/router';
import { AppComponent } from './app/app.component';
import { SearchPanelComponent } from './app/search-panel.component';

const routes: Routes = [
  { path: 'search', component: SearchPanelComponent },
  { path: '**', redirectTo: 'search' },
];

bootstrapApplication(AppComponent, {
  providers: [provideRouter(routes, withHashLocation())],
}).catch((err) => console.error(err));
