import { customAlphabet } from "nanoid";

const id = customAlphabet("0123456789ABCDEFGHJKMNPQRSTVWXYZ", 16);
export const createRunId = (): string => `run_${id()}`;
export const createJobId = (): string => `job_${id()}`;
export const createArtifactId = (): string => `art_${id()}`;
