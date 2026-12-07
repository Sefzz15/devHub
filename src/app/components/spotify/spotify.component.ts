import {NgApexchartsModule} from 'ng-apexcharts';
import {DatePipe, DecimalPipe} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {TranslatePipe} from '../../../pipes/translate.pipe';
import {Component, OnInit, computed, signal, inject} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {EMPTY, Subject, catchError, debounceTime, forkJoin, map, switchMap} from 'rxjs';
import {ISpotifyValuesResponse, ITopGenreDto} from '../../../interfaces/ISpotify';
import {SpotifyService} from '../../../services/spotify.service';
import {Column} from '../../../interfaces/ISpotify';
import {ISpotifyFilters, ITopArtistDto, ITopTrackDto} from '../../../interfaces/ISpotify';
import {ApexChart, ApexLegend, ApexResponsive, ApexTooltip,} from "ng-apexcharts";

@Component({
  selector: 'app-spotify',
  standalone: true,
  imports: [NgApexchartsModule, FormsModule, DatePipe, DecimalPipe, TranslatePipe],

  templateUrl: './spotify.component.html',
  styleUrls: ['./spotify.component.css', '../admin/admin.component.css']
})
export class SpotifyComponent implements OnInit {

  columns: Column[] = [
    {key: 'id', label: 'ID', visible: true},
    {key: 'ts', label: 'Timestamp', visible: true},
    {key: 'master_metadata_track_name', label: 'Track Name', visible: true},
    {key: 'master_metadata_album_artist_name', label: 'Album Artist', visible: true},
    {key: 'master_metadata_album_album_name', label: 'Album Name', visible: true},
    {key: 'spotify_track_uri', label: 'Spotify URI', visible: true},
    {key: 'platform', label: 'Platform', visible: false},
    {key: 'ms_played', label: 'msPlayed', visible: false},
    {key: 'conn_country', label: 'Country', visible: false},
    {key: 'ip_addr', label: 'IP Address', visible: false},
    {key: 'episode_name', label: 'Episode Name', visible: false},
    {key: 'episode_show_name', label: 'Episode Show', visible: false},
    {key: 'spotify_episode_uri', label: 'Episode URI', visible: false},
    {key: 'audiobook_title', label: 'Audiobook Title', visible: false},
    {key: 'audiobook_uri', label: 'Audiobook URI', visible: false},
    {key: 'audiobook_chapter_uri', label: 'Chapter URI', visible: false},
    {key: 'audiobook_chapter_title', label: 'Chapter Title', visible: false},
    {key: 'reason_start', label: 'Reason Start', visible: false},
    {key: 'reason_end', label: 'Reason End', visible: false},
    {key: 'shuffle', label: 'Shuffle', visible: false},
    {key: 'skipped', label: 'Skipped', visible: false},
    {key: 'offline', label: 'Offline', visible: false},
    {key: 'offline_timestamp', label: 'Offline Timestamp', visible: false},
    {key: 'incognito_mode', label: 'Incognito', visible: false},
  ];

  readonly spotifyList = signal<ISpotifyValuesResponse[]>([]);
  readonly pageLoaded = signal(false);
  filters: ISpotifyFilters = {type: 'all', dateFrom: null, dateTo: null, query: ''};
  readonly topTracks = signal<ITopTrackDto[]>([]);
  readonly topArtists = signal<ITopArtistDto[]>([]);
  readonly topGenres = signal<ITopGenreDto[]>([]);

  readonly years = signal<number[]>([]);
  readonly selectedYear = signal<number | null>(null);
  readonly countBy = signal<'time' | 'plays'>('time');
  readonly shownCountBy = signal<'time' | 'plays'>('time');
  readonly totalItems = signal(0);
  readonly pageSize = signal(100);
  readonly currentPage = signal(1);
  currentSortColumn: string = '';
  currentSortDirection: 'asc' | 'desc' = 'asc';


  private readonly _spotifyService = inject(SpotifyService);

  private readonly _pageRequests = new Subject<{
    page: number;
    pageSize: number;
    sortColumn?: string;
    sortDirection: 'asc' | 'desc';
    filters: ISpotifyFilters
  }>();
  private readonly _insightRequests = new Subject<{ countBy: 'time' | 'plays'; filters: ISpotifyFilters }>();
  private readonly _queryChanges = new Subject<void>();

  constructor() {
    this._queryChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.applyFilters());

    this._pageRequests
      .pipe(
        switchMap((r) =>
          this._spotifyService
            .getPage(r.page, r.pageSize, r.sortColumn, r.sortDirection, r.filters)
            .pipe(catchError(() => EMPTY)),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((response) => {
        this.spotifyList.set(response.items);
        this.pageLoaded.set(true);
        this.totalItems.set(response.totalItems);
        this.currentPage.set(response.page);
        this.pageSize.set(response.pageSize);
      });

    this._insightRequests
      .pipe(
        switchMap((r) =>
          forkJoin({
            tracks: this._spotifyService.topTracks(10, r.countBy, r.filters),
            artists: this._spotifyService.topArtists(10, r.countBy, r.filters),
            genres: this._spotifyService.topGenres(10, r.countBy, {...r.filters, type: 'songs'}),
          }).pipe(
            map((rows) => ({...rows, countBy: r.countBy})),
            catchError(() => EMPTY),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({countBy, tracks, artists, genres}) => {
        this.shownCountBy.set(countBy);
        this.topTracks.set(tracks);
        this.topArtists.set(artists);
        this.topGenres.set(genres);
      });
  }

  ngOnInit(): void {
    this.years.set(this.buildYears(2016));
    this.loadPage(this.currentPage(), this.pageSize());
    this.loadInsights();
  }

  loadPage(page: number, pageSize: number): void {
    this._pageRequests.next({
      page,
      pageSize,
      sortColumn: this.currentSortColumn || undefined,
      sortDirection: this.currentSortDirection,
      // Snapshot: filters is mutated in place by ngModel.
      filters: {...this.filters},
    });
  }

  onPageChange(newPage: number) {
    this.loadPage(newPage, this.pageSize());
  }

  private applyFilters(): void {
    this.loadPage(1, this.pageSize());
    this.loadInsights();
  }

  onQueryChange(): void {
    this._queryChanges.next();
  }

  onDateInputChange(): void {
    this.selectedYear.set(null);
    this.applyFilters();
  }

  onInspect(item: ISpotifyValuesResponse): void {
    console.log('Inspecting item:', item);
  }

  extractSpotifyId(uri: string): string {
    const parts = uri.split(':');
    return parts.length === 3 ? parts[2] : '';
  }

  // Spotify timestamps are UTC but arrive without a zone, which Date would read as local time.
  asUtc(ts: string): Date {
    return new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(ts) ? ts : ts + 'Z');
  }

  onSort(column: string): void {
    if (this.currentSortColumn === column) {
      this.currentSortDirection = this.currentSortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.currentSortColumn = column;
      this.currentSortDirection = 'asc';
    }
    this.loadPage(1, this.pageSize());
  }


  setRange(range: '4w' | '6m' | '12m') {
    const today = new Date();
    const fromDate = new Date(today);
    if (range === '4w') fromDate.setDate(today.getDate() - 28);
    if (range === '6m') fromDate.setMonth(today.getMonth() - 6);
    if (range === '12m') fromDate.setFullYear(today.getFullYear() - 1);

    this.filters.dateFrom = this.toLocalIsoDate(fromDate);
    this.filters.dateTo = this.toLocalIsoDate(today);
    this.selectedYear.set(null);
    this.applyFilters();
  }

  // toISOString() converts to UTC, which is the previous day just after local midnight.
  private toLocalIsoDate(d: Date): string {
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
  }

  private buildYears(startYear = 2016): number[] {
    const now = new Date().getFullYear();
    const out: number[] = [];
    for (let y = now; y >= startYear; y--) out.push(y);
    return out;
  }

  setYearRange(year: number | null) {
    if (!year) return;
    this.selectedYear.set(year);
    const from = new Date(Date.UTC(year, 0, 1));
    const to = new Date(Date.UTC(year + 1, 0, 1)); // exclusive

    this.filters.dateFrom = from.toISOString().slice(0, 10);
    this.filters.dateTo = to.toISOString().slice(0, 10);

    this.applyFilters();
  }

  toggleCountBy() {
    this.countBy.set(this.countBy() === 'time' ? 'plays' : 'time');
    this.loadInsights();
  }

  fmtMs(ms: number): string {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h ? `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}` : `${m}:${sec.toString().padStart(2, '0')}`;
  }

  loadInsights(): void {
    this._insightRequests.next({countBy: this.countBy(), filters: {...this.filters}});
  }

  resetFilters() {
    this.filters = {type: 'all', dateFrom: null, dateTo: null, query: ''};
    this.countBy.set('time');
    this.selectedYear.set(null);
    this.applyFilters();
  }

  // The legend is drawn in the template: ApexCharts' own legend shrinks the
  // donut to fit, so donuts with longer labels came out smaller.
  donutChart: ApexChart = {type: 'donut', height: 260};
  legend: ApexLegend = {show: false};
  tooltip: ApexTooltip = {
    y: {
      formatter: (val: number) => this.shownCountBy() === 'time' ? this.fmtMs(val) : `${val} plays`
    }
  };
  donutResponsive: ApexResponsive[] = [{breakpoint: 768, options: {chart: {height: 220}}}];
  readonly donutColors = [
    '#008ffb', '#00b37a', '#e0a000', '#ff4560', '#775dd0',
    '#3e4684', '#f06ca8', '#26a69a', '#8d6e63', '#90a4ae',
  ];

  readonly songLabels = computed(() => this.topTracks().map((t) => `${t.trackName} — ${t.artistName}`));
  readonly songSeries = computed(() => this.topTracks().map((t) => this.byTime() ? t.totalMs : t.plays));
  readonly artistLabels = computed(() => this.topArtists().map((a) => a.artistName));
  readonly artistSeries = computed(() => this.topArtists().map((a) => this.byTime() ? a.totalMs : a.plays));
  readonly genreLabels = computed(() => this.topGenres().map((g) => g.genre));
  readonly genreSeries = computed(() => this.topGenres().map((g) => this.byTime() ? g.totalMsWeighted : g.playsWeighted));

  readonly donuts = computed(() => [
    {title: 'spotify.topSongs', labels: this.songLabels(), series: this.songSeries()},
    {title: 'spotify.topArtists', labels: this.artistLabels(), series: this.artistSeries()},
    ...(this.topGenres().length
      ? [{title: 'spotify.topGenres', labels: this.genreLabels(), series: this.genreSeries()}]
      : []),
  ]);

  private byTime(): boolean {
    return this.shownCountBy() === 'time';
  }
}
