import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { ColorService } from '../../services/color.service';

export interface FeaturePreview {
  title: string;
  description: string;
  image?: string;
  alt?: string;
  withBorder?: boolean;
}

@Component({
  selector: 'app-release-features',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (feature of features(); track feature.title) {
      <section class="feature-card" [class.text-only]="!feature.image">
        <div class="feature-copy">
          <h2 class="mb-3 text-3xl font-bold">{{ feature.title }}</h2>
          <p>{{ feature.description }}</p>
        </div>
        @if (feature.image) {
          <img
            [class.with-border]="feature.withBorder"
            [src]="'assets/images/' + feature.image + '-' + (colorService.isDarkMode() ? 'dark' : 'light') + '.png'"
            [alt]="feature.alt ?? ''"
            [loading]="$first ? 'eager' : 'lazy'"
          >
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: clamp(2.5rem, 8dvw, 7rem);
      width: min(100%, 1240px);
    }

    .feature-card {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
      grid-template-areas: "copy image";
      align-items: center;
      gap: clamp(1rem, 4dvw, 3rem);
    }

    .feature-card.text-only .feature-copy {
      grid-column: 1 / -1;
      max-width: 42rem;
    }

    .feature-copy {
      grid-area: copy;
      max-width: 28rem;
    }

    img {
      grid-area: image;
      display: block;
      justify-self: center;
      max-width: 100%;
      max-height: 44rem;
      object-fit: contain;
    }

    img.with-border {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 1.25rem;
    }

    @media (width > 720px) {
      .feature-card:has(img):nth-child(even) {
        grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
        grid-template-areas: "image copy";
      }
    }

    @media (max-width: 720px) {
      .feature-card {
        grid-template-columns: minmax(0, 1fr);
        grid-template-areas: "copy" "image";
      }
    }
  `,
})
export class ReleaseFeaturesComponent {
  protected readonly colorService = inject(ColorService);
  readonly features = input.required<readonly FeaturePreview[]>();
}
