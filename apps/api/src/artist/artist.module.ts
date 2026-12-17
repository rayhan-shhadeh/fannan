import { Module, type DynamicModule } from '@nestjs/common';
import { ArtistController, ArtistReviewController } from './artist.controller.js';
import { ArtistService } from './artist.service.js';
import { EVIDENCE_SETTINGS, EvidenceObjectStore, EvidenceScanner, type EvidenceSettings } from './evidence-infrastructure.js';
import { ArtistEvidenceService } from './evidence.service.js';

@Module({
  controllers: [ArtistController, ArtistReviewController],
  providers: [ArtistService, ArtistEvidenceService, EvidenceObjectStore, EvidenceScanner],
  exports: [ArtistEvidenceService, EvidenceObjectStore],
})
export class ArtistModule {
  static register(evidence: EvidenceSettings | null): DynamicModule {
    return { module: ArtistModule, global: true, providers: [{ provide: EVIDENCE_SETTINGS, useValue: evidence }] };
  }
}
