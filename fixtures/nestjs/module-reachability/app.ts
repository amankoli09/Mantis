@Controller('included') class IncludedController { @Get() index() {} }
@Controller('excluded') class ExcludedController { @Get() index() {} }
@Module({ controllers: [IncludedController] }) class FeatureModule {}
@Module({ controllers: [ExcludedController] }) class UnusedModule {}
@Module({ imports: [FeatureModule] }) class AppModule {}
NestFactory.create(AppModule);
