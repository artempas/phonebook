import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withHashLocation, type Routes } from '@angular/router';
import { AppComponent } from './app/app.component';
import { ContactFormComponent } from './app/contact-form.component';
import { DuplicatesViewComponent } from './app/duplicates-view.component';
import { SearchPanelComponent } from './app/search-panel.component';
import { SetupFormComponent } from './app/setup-form.component';

const routes: Routes = [
  { path: 'search', component: SearchPanelComponent },
  { path: 'setup', component: SetupFormComponent },
  { path: 'contact', component: ContactFormComponent },
  { path: 'duplicates', component: DuplicatesViewComponent },
  { path: '**', redirectTo: 'search' },
];

bootstrapApplication(AppComponent, {
  providers: [provideRouter(routes, withHashLocation())],
}).catch((err) => console.error(err));
