import { Module } from '@nestjs/common';
import {
  ArtistArtworkMediaController, ArtistCatalogController, ArtworkMediaController, ArtworkModerationController,
  CategoriesController, ProductsController, SearchController,
} from './catalog.controller.js';
import { CatalogService } from './catalog.service.js';
import { DiscoveryService } from './discovery.service.js';

@Module({
  controllers: [ArtistCatalogController, ProductsController, ArtworkMediaController, ArtistArtworkMediaController,
    ArtworkModerationController, CategoriesController, SearchController],
  providers: [CatalogService, DiscoveryService],
})
export class CatalogModule {}
