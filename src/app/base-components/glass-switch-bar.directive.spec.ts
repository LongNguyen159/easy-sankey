import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { GlassSwitchBarDirective } from './glass-switch-bar.directive';

@Component({
  imports: [MatButtonToggleModule, GlassSwitchBarDirective],
  template: `
    <div style="transform: scale(0.8)">
      <mat-button-toggle-group appGlassSwitchBar value="second" hideSingleSelectionIndicator>
        <mat-button-toggle value="first">First</mat-button-toggle>
        <mat-button-toggle value="second">Second</mat-button-toggle>
      </mat-button-toggle-group>
    </div>
  `,
})
class TestHostComponent {}

describe('GlassSwitchBarDirective', () => {
  it('aligns the initial highlight when rendered during a dialog scale animation', async () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const host: HTMLElement = fixture.nativeElement;
    const wrapper = host.querySelector('div')!;
    const group = host.querySelector('mat-button-toggle-group')!;
    const selected = group.querySelector('.mat-button-toggle-checked')!;
    expect(group.hasAttribute('data-glass-highlight')).toBeTrue();

    // Let the dialog reach its final scale without changing the selection.
    wrapper.style.transform = 'none';
    const groupBounds = group.getBoundingClientRect();
    const selectedBounds = selected.getBoundingClientRect();
    const highlight = getComputedStyle(group, '::before');
    const position = new DOMMatrixReadOnly(highlight.transform);

    expect(position.m41).toBeCloseTo(selectedBounds.left - groupBounds.left, 1);
    expect(position.m42).toBeCloseTo(selectedBounds.top - groupBounds.top, 1);
    expect(parseFloat(highlight.width)).toBeCloseTo(selectedBounds.width, 1);
    expect(parseFloat(highlight.height)).toBeCloseTo(selectedBounds.height, 1);
  });
});
