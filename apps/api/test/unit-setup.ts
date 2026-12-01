import 'reflect-metadata';
import { Logger } from '@nestjs/common';

// Failure paths are exercised on purpose; their logs are only noise in the test output.
Logger.overrideLogger(false);
