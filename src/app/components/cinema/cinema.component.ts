import {DatePipe, NgOptimizedImage} from '@angular/common';
import {Component, computed, inject, signal, TemplateRef} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {MatDialog, MatDialogClose} from '@angular/material/dialog';
import {IFilm, IScreeningSession} from '../../../interfaces/IFilm';
import {TranslatePipe} from '../../../pipes/translate.pipe';
import {TranslationService} from '../../../services/translation.service';
import {FILMS, SCRAPED_AT} from './films.data';

type SortKey = 'rating' | 'year' | 'title';

interface ICinemaShowtimes {
  cinema: string;
  days: IScreeningSession[];
}

interface IFilmCard {
  film: IFilm;
  showtimes: ICinemaShowtimes[];
}

const DEFAULT_CITY = 'Θεσσαλονίκη';

const CITY_KEYS: Record<string, string> = {
  'Αθήνα': 'cinema.athens',
  'Θεσσαλονίκη': 'cinema.thessaloniki',
};

const COMPARATORS: Record<SortKey, (a: IFilm, b: IFilm) => number> = {
  rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1),
  year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
  title: (a, b) => a.title.localeCompare(b.title, 'el'),
};

function isoDate(daysFromToday = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function distinct(values: string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b, 'el'));
}

@Component({
  standalone: true,
  imports: [FormsModule, NgOptimizedImage, DatePipe, MatDialogClose, TranslatePipe],
  selector: 'app-cinema',
  templateUrl: './cinema.component.html',
  styleUrls: ['../admin/admin.component.css', './cinema.component.css'],
})
export class CinemaComponent {
  private readonly _dialog = inject(MatDialog);
  private readonly _translation = inject(TranslationService);

  readonly scrapedAt = SCRAPED_AT;
  readonly totalCount = FILMS.length;
  readonly today = isoDate();
  readonly tomorrow = isoDate(1);
  readonly cities = distinct(FILMS.map(f => f.city));
  private readonly _initialCity = this.cities.includes(DEFAULT_CITY) ? DEFAULT_CITY : '';

  // An empty string means "no filter".
  readonly query = signal('');
  readonly selectedCity = signal(this._initialCity);
  readonly selectedGenre = signal('');
  readonly selectedCinema = signal('');
  readonly selectedDate = signal('');
  readonly openAirOnly = signal(false);
  readonly sortKey = signal<SortKey>('rating');

  private readonly _cityFilms = computed(() => {
    const city = this.selectedCity();
    return city ? FILMS.filter(f => f.city === city) : FILMS;
  });

  readonly genres = computed(() => distinct(this._cityFilms().flatMap(f => f.genres)));
  readonly cinemas = computed(() => distinct(this._cityFilms().flatMap(f => f.cinemas)));
  readonly availableDates = computed(() =>
    distinct(this._cityFilms().flatMap(f => f.dates)).filter(d => d >= this.today));

  readonly cards = computed<IFilmCard[]>(() => {
    const query = this.query().trim().toLowerCase();
    const genre = this.selectedGenre();

    return this._cityFilms()
      .filter(f => !genre || f.genres.includes(genre))
      .filter(f => !query || this.matchesQuery(f, query))
      .map(film => ({film, showtimes: this.showtimes(film)}))
      .filter(card => card.showtimes.length > 0)
      .sort((a, b) => COMPARATORS[this.sortKey()](a.film, b.film));
  });

  /** Fixed at load: NgOptimizedImage throws if an image's priority changes later. */
  readonly prioritySlugs = new Set(this.cards().slice(0, 5).map(c => c.film.slug));

  /** Upcoming screenings that match the day, cinema and open-air filters. */
  private showtimes(film: IFilm): ICinemaShowtimes[] {
    const date = this.selectedDate();
    const cinema = this.selectedCinema();

    return film.screenings
      .filter(s => (!cinema || s.cinema === cinema) && (!this.openAirOnly() || s.openAir))
      .map(s => ({
        cinema: s.cinema,
        days: s.sessions.filter(x => x.times.length > 0 && (date ? x.date === date : x.date >= this.today)),
      }))
      .filter(s => s.days.length > 0);
  }

  private matchesQuery(film: IFilm, query: string): boolean {
    return [film.title, film.originalTitle, film.director, ...(film.cast ?? [])]
      .some(text => text?.toLowerCase().includes(query));
  }

  /** Drop selections that don't exist in the newly selected city. */
  onCityChange(): void {
    if (!this.genres().includes(this.selectedGenre())) this.selectedGenre.set('');
    if (!this.cinemas().includes(this.selectedCinema())) this.selectedCinema.set('');
    if (!this.availableDates().includes(this.selectedDate())) this.selectedDate.set('');
  }

  openShowtimes(card: IFilmCard, template: TemplateRef<unknown>): void {
    this._dialog.open(template, {
      data: card,
      width: '820px',
      maxWidth: '92vw',
      ariaLabel: card.film.title,
      panelClass: 'confirm-dialog-panel',
    });
  }

  clearFilters(): void {
    this.query.set('');
    this.selectedCity.set(this._initialCity);
    this.selectedGenre.set('');
    this.selectedCinema.set('');
    this.selectedDate.set('');
    this.openAirOnly.set(false);
    this.sortKey.set('rating');
  }

  /** One line under the title; the city only matters when several are listed. */
  meta(film: IFilm): string {
    return [
      this.selectedCity() ? '' : this.cityLabel(film.city),
      film.year,
      film.durationMin ? `${film.durationMin}′` : '',
      film.genres[0],
    ].filter(Boolean).join(' · ');
  }

  /** The film's own page when it is known (this also opens the mobile app on it), otherwise a search. */
  letterboxdUrl(film: IFilm): string {
    if (film.letterboxd) return `https://letterboxd.com/film/${film.letterboxd}/`;
    if (film.imdbId) return `https://letterboxd.com/imdb/${film.imdbId}/`;
    // Titles can be "Original / English" (the English one searches best) or end in "-1994".
    // The year is left out: the sources sometimes get it wrong, and then nothing is found.
    const title = (film.originalTitle ?? film.title).split(' / ').at(-1)!.replace(/\s*-\d{4}$/, '');
    return `https://letterboxd.com/search/films/${encodeURIComponent(title)}/`;
  }

  cityLabel(city: string): string {
    const key = CITY_KEYS[city];
    return key ? this._translation.translate(key) : city;
  }

  dateLabel(iso: string): string {
    if (iso === this.today) return this._translation.translate('cinema.today');
    if (iso === this.tomorrow) return this._translation.translate('cinema.tomorrow');
    const [y, m, d] = iso.split('-').map(Number);
    const locale = this._translation.lang() === 'el' ? 'el-GR' : 'en-GB';
    return new Date(y, m - 1, d).toLocaleDateString(locale, {weekday: 'short', day: 'numeric', month: 'short'});
  }

  ratingClass(rating: number): string {
    if (rating >= 7) return 'rating-good';
    if (rating >= 5) return 'rating-mid';
    return 'rating-bad';
  }
}
