package com.techshort.studio;

import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

/** Native MP4 probe / PCM decode helpers for on-device verification reports. */
public final class MobileMediaAnalyzer {
    private MobileMediaAnalyzer() {}

    public static JSONObject probe(File file) throws Exception {
        MediaExtractor extractor = new MediaExtractor();
        try {
            extractor.setDataSource(file.getAbsolutePath());
            int trackCount = extractor.getTrackCount();
            int videoTrack = -1;
            int audioTrack = -1;
            MediaFormat videoFormat = null;
            MediaFormat audioFormat = null;
            long durationUs = 0;
            long videoDurationUs = 0;
            for (int i = 0; i < trackCount; i++) {
                MediaFormat format = extractor.getTrackFormat(i);
                String mime = format.getString(MediaFormat.KEY_MIME);
                if (mime == null) continue;
                long trackDuration = format.containsKey(MediaFormat.KEY_DURATION) ? format.getLong(MediaFormat.KEY_DURATION) : 0;
                if (trackDuration > durationUs) durationUs = trackDuration;
                if (mime.startsWith("video/") && videoTrack < 0) {
                    videoTrack = i;
                    videoFormat = format;
                    videoDurationUs = trackDuration;
                } else if (mime.startsWith("audio/") && audioTrack < 0) {
                    audioTrack = i;
                    audioFormat = format;
                }
            }
            JSONObject out = new JSONObject();
            out.put("hasVideo", videoTrack >= 0);
            out.put("hasAudio", audioTrack >= 0);
            int frameCount = 0;
            if (videoTrack >= 0 && videoFormat != null) {
                extractor.selectTrack(videoTrack);
                extractor.seekTo(0, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
                ByteBuffer scratch = ByteBuffer.allocate(1024 * 1024);
                long firstPts = -1;
                long lastPts = -1;
                while (true) {
                    int sampleTime = (int) extractor.getSampleTime();
                    if (sampleTime < 0) break;
                    if (firstPts < 0) firstPts = sampleTime;
                    lastPts = sampleTime;
                    frameCount++;
                    int size = extractor.readSampleData(scratch, 0);
                    if (size < 0 && sampleTime >= 0) {
                        // some extractors report -1 for zero-byte? still advance
                    }
                    if (!extractor.advance()) break;
                }
                JSONObject video = new JSONObject();
                String mime = videoFormat.getString(MediaFormat.KEY_MIME);
                video.put("codec", "video/avc".equals(mime) ? "h264" : (mime == null ? "unknown" : mime));
                video.put("width", videoFormat.containsKey(MediaFormat.KEY_WIDTH) ? videoFormat.getInteger(MediaFormat.KEY_WIDTH) : 0);
                video.put("height", videoFormat.containsKey(MediaFormat.KEY_HEIGHT) ? videoFormat.getInteger(MediaFormat.KEY_HEIGHT) : 0);
                double fps = 0;
                if (videoFormat.containsKey(MediaFormat.KEY_FRAME_RATE)) {
                    try {
                        fps = videoFormat.getInteger(MediaFormat.KEY_FRAME_RATE);
                    } catch (Exception ignored) {
                        try {
                            fps = videoFormat.getFloat(MediaFormat.KEY_FRAME_RATE);
                        } catch (Exception ignoredAgain) {
                        }
                    }
                }
                if (fps <= 0 && frameCount > 1 && lastPts > firstPts) {
                    fps = (frameCount - 1) * 1000000.0 / (lastPts - firstPts);
                } else if (fps <= 0 && videoDurationUs > 0 && frameCount > 0) {
                    fps = frameCount * 1000000.0 / videoDurationUs;
                }
                video.put("fps", Math.round(fps * 1000.0) / 1000.0);
                video.put("nbFrames", frameCount);
                video.put("durationSec", (videoDurationUs > 0 ? videoDurationUs : durationUs) / 1000000.0);
                video.put("pixFmt", "yuv420p");
                out.put("video", video);
            } else {
                out.put("video", JSONObject.NULL);
            }
            if (audioTrack >= 0 && audioFormat != null) {
                JSONObject audio = new JSONObject();
                String mime = audioFormat.getString(MediaFormat.KEY_MIME);
                audio.put("codec", "audio/mp4a-latm".equals(mime) ? "aac" : (mime == null ? "unknown" : mime));
                audio.put("sampleRate", audioFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? audioFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 0);
                audio.put("channels", audioFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? audioFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 0);
                out.put("audio", audio);
            } else {
                out.put("audio", JSONObject.NULL);
            }
            if (durationUs <= 0) {
                MediaMetadataRetriever retriever = new MediaMetadataRetriever();
                try {
                    retriever.setDataSource(file.getAbsolutePath());
                    String value = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                    if (value != null) durationUs = Long.parseLong(value) * 1000L;
                } finally {
                    try {
                        retriever.release();
                    } catch (Exception ignored) {
                    }
                }
            }
            out.put("durationSec", durationUs / 1000000.0);
            out.put("bytes", file.length());
            return out;
        } finally {
            try {
                extractor.release();
            } catch (Exception ignored) {
            }
        }
    }

    public static JSONObject decodeAudioToPcm(File input, File output, int targetSampleRate, int targetChannels) throws Exception {
        MediaExtractor extractor = new MediaExtractor();
        int audioTrack = -1;
        MediaFormat format = null;
        try {
            extractor.setDataSource(input.getAbsolutePath());
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat candidate = extractor.getTrackFormat(i);
                String mime = candidate.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    audioTrack = i;
                    format = candidate;
                    break;
                }
            }
            if (audioTrack < 0 || format == null) throw new IllegalStateException("no audio track in " + input.getName());
            extractor.selectTrack(audioTrack);
            String mime = format.getString(MediaFormat.KEY_MIME);
            try {
                format.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT);
            } catch (Exception ignored) {
            }
            MediaCodec decoder = MediaCodec.createDecoderByType(mime);
            decoder.configure(format, null, null, 0);
            decoder.start();
            File parent = output.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IllegalStateException("cannot create PCM dir");
            FileOutputStream stream = new FileOutputStream(output, false);
            int outSampleRate = targetSampleRate;
            int outChannels = targetChannels;
            int pcmEncoding = AudioFormat.ENCODING_PCM_16BIT;
            long totalBytes = 0;
            try {
                MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                boolean inputDone = false;
                boolean outputDone = false;
                long deadline = System.currentTimeMillis() + 120000;
                while (!outputDone && System.currentTimeMillis() < deadline) {
                    boolean progressed = false;
                    if (!inputDone) {
                        int inputIndex = decoder.dequeueInputBuffer(5000);
                        if (inputIndex >= 0) {
                            ByteBuffer inputBuffer = decoder.getInputBuffer(inputIndex);
                            if (inputBuffer != null) {
                                int size = extractor.readSampleData(inputBuffer, 0);
                                if (size < 0) {
                                    decoder.queueInputBuffer(inputIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                    inputDone = true;
                                } else {
                                    long pts = extractor.getSampleTime();
                                    int flags = extractor.getSampleFlags() == MediaExtractor.SAMPLE_FLAG_SYNC ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
                                    decoder.queueInputBuffer(inputIndex, 0, size, pts, flags);
                                    extractor.advance();
                                }
                                progressed = true;
                            }
                        }
                    }
                    int outputIndex = decoder.dequeueOutputBuffer(info, inputDone ? 10000 : 1000);
                    if (outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        MediaFormat outFormat = decoder.getOutputFormat();
                        if (outFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE)) outSampleRate = outFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                        if (outFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) outChannels = outFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                        if (outFormat.containsKey("pcm-encoding")) {
                            try {
                                pcmEncoding = outFormat.getInteger("pcm-encoding");
                            } catch (Exception ignored) {
                            }
                        }
                        progressed = true;
                    } else if (outputIndex >= 0) {
                        ByteBuffer outputBuffer = decoder.getOutputBuffer(outputIndex);
                        if (outputBuffer != null && info.size > 0) {
                            outputBuffer.position(info.offset);
                            outputBuffer.limit(info.offset + info.size);
                            byte[] data = new byte[info.size];
                            outputBuffer.get(data);
                            byte[] pcm16 = toPcm16(data, pcmEncoding);
                            stream.write(pcm16);
                            totalBytes += pcm16.length;
                        }
                        decoder.releaseOutputBuffer(outputIndex, false);
                        progressed = true;
                        if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outputDone = true;
                    }
                    if (!progressed) Thread.sleep(5);
                }
            } finally {
                stream.close();
                try {
                    decoder.stop();
                } catch (Exception ignored) {
                }
                decoder.release();
            }
            JSONObject out = new JSONObject();
            out.put("sampleRate", outSampleRate);
            out.put("channels", outChannels);
            out.put("frames", outChannels > 0 ? totalBytes / (2L * outChannels) : 0);
            out.put("bytes", totalBytes);
            return out;
        } finally {
            try {
                extractor.release();
            } catch (Exception ignored) {
            }
        }
    }

    private static byte[] toPcm16(byte[] data, int pcmEncoding) {
        if (pcmEncoding == AudioFormat.ENCODING_PCM_16BIT) return data;
        if (pcmEncoding == AudioFormat.ENCODING_PCM_FLOAT) {
            ByteBuffer in = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
            int samples = data.length / 4;
            byte[] out = new byte[samples * 2];
            ByteBuffer outBuffer = ByteBuffer.wrap(out).order(ByteOrder.LITTLE_ENDIAN);
            for (int i = 0; i < samples; i++) {
                float value = in.getFloat();
                int sample = Math.round(Math.max(-1f, Math.min(1f, value)) * 32767f);
                outBuffer.putShort((short) sample);
            }
            return out;
        }
        if (pcmEncoding == AudioFormat.ENCODING_PCM_8BIT) {
            byte[] out = new byte[data.length * 2];
            for (int i = 0; i < data.length; i++) {
                int signed = (data[i] & 0xff) - 128;
                short value = (short) (signed << 8);
                out[i * 2] = (byte) (value & 0xff);
                out[i * 2 + 1] = (byte) ((value >> 8) & 0xff);
            }
            return out;
        }
        return data;
    }
}
